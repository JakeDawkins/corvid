import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, MutableRefObject } from "react";
import type { AgentsStatus, Cache, Card, CardKind, Link, NeedsYou, T3Project } from "./types";
import { cleanLink, linkKind, parseThreadId, pastedLink } from "./links";
import { loadT3Projects, startT3Thread } from "./api";
import { GenericLine, IssueLine, PrLine, ThreadBadge } from "./Badges";
import { ClaudeLogo } from "./ClaudeLogo";
import { ArchiveIcon, CheckIcon, IdCardIcon, UnarchiveIcon } from "./icons";
import { COLORS, textOn } from "./colors";
import { ComplexityPicker } from "./Complexity";
import { KindPicker, TaskCheck } from "./Kind";
import { isTask, isTaskDone } from "./cards";
import { parseSteps, toggleStep } from "./checklist";
import { formatDueDate } from "./Due";
import { NotesMarkdown } from "./Markdown";
import { NeedsYouBanner } from "./NeedsYou";
import { useMask } from "./mask";
import { arrows, typedArrows } from "./arrows";

// Human label for a link's auto-detected kind, shown beside each link row.
const KIND_LABEL: Record<ReturnType<typeof linkKind>, string> = {
  pr: "PR",
  linear: "Linear",
  generic: "Link",
};

// Tooltip on fields made read-only by masked mode, which shows placeholder text.
const MASKED_HINT = "Masked mode is on (Shift+M to turn off)";

// The fields of `next` that differ from `prev`, so saving only writes what the
// user edited and leaves fields an agent changed meanwhile (e.g. a linked
// thread or PR) alone.
function changedFields(prev: Card, next: Card): Partial<Card> {
  const changes: Partial<Card> = {};
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)] as (keyof Card)[]);
  for (const k of keys) {
    if (JSON.stringify(prev[k]) !== JSON.stringify(next[k])) {
      (changes as Record<string, unknown>)[k] = next[k];
    }
  }
  return changes;
}

// What the two agent prompts share: the card itself, the user's own guidance
// typed in the Copy prompt dialog (marked as overriding everything else), notes
// and links, and linking the T3 Code thread back to the card.
function promptHead(card: Card, instructions: string): string[] {
  const task = isTask(card);
  const lines: string[] = [];
  lines.push(
    task
      ? "Do the following task from my Corvid board. It's one small, self-contained thing to do, not a project."
      : "Work on the following task from my Corvid board.",
  );
  lines.push("");
  lines.push(`Task: ${card.title.trim() || "(untitled)"}`);
  lines.push(`Card ID: ${card.id}`);
  if (card.complexity && !task) lines.push(`Estimated complexity: ${card.complexity}`);
  if (card.dueDate) lines.push(`Due: ${formatDueDate(card.dueDate)}`);
  if (instructions.trim()) {
    lines.push("");
    lines.push(
      task
        ? "IMPORTANT: My instructions for this task. They take priority over the card notes and any linked resource."
        : "IMPORTANT: My instructions for this task. They take priority over the ticket, the card notes, the project context, and any linked resource. Where they disagree, follow these, and update the project context to match.",
    );
    lines.push(instructions.trim());
  }
  if (card.notes?.trim()) {
    lines.push("");
    lines.push("Notes:");
    lines.push(card.notes.trim());
  }
  const real = card.links.filter((l) => l.url.trim());
  if (real.length) {
    lines.push("");
    lines.push("Relevant links:");
    for (const l of real) {
      const label = l.label.trim() ? `${l.label.trim()} — ` : "";
      lines.push(`- ${label}${KIND_LABEL[linkKind(l.url)]}: ${l.url}`);
    }
  }
  lines.push("");
  lines.push(
    `Before you start, link your T3 Code thread to this card so the board shows when you're working on it: with the corvid skill, run \`link-thread ${card.id}\` (it finds the thread working in the current directory, or pass your thread id). It does nothing if the card already has that thread.`,
  );
  return lines;
}

// Standing instructions both kinds of card get.
const LINEAR_IN_PROGRESS =
  "When you start work, mark this task's Linear issue and Linear project (from the links, notes, or ticket) as In Progress: move the issue to its team's In Progress state and set the project's status to In Progress. Only move ones that haven't started yet (triage, backlog, todo, or planned). Leave anything already in progress, in review, done, or canceled where it is.";
const watchAndFix = (kind: CardKind) =>
  `Work on this autonomously with the watch-and-fix skill: build it, draft the QA handoff for me, then watch Slack, the GitHub PRs, and Linear for QA and review feedback and fix what's relevant until the ${kind} is done. If the change should ship behind a Statsig experiment and none exists yet, set one up following the conventions of other experiments on the same surface. Before naming it, check the spec (its document properties first, then its body) for a Statsig experiment name, and if it has one, use that exact name. Test UI changes in a browser (the skill covers both).`;
const NEVER_MESSAGE =
  "Never send a Slack message, Linear comment, or GitHub comment to a real person unless I ask you to. Draft it and flag this card instead.";

// Build a paste-ready instruction for an AI agent to work on this card.
function buildAgentPrompt(card: Card, instructions = ""): string {
  return isTask(card) ? buildTaskPrompt(card, instructions) : buildProjectPrompt(card, instructions);
}

// A task: do the one thing and report the result. The watch-and-fix skill is only
// for tasks that change code. It has no project context, and the user ticks it off.
function buildTaskPrompt(card: Card, instructions: string): string {
  const lines = promptHead(card, instructions);
  const flag = (reason: string, action: string) =>
    `\`needs-you ${card.id} --reason "${reason}" --action "${action}"\``;
  lines.push("");
  lines.push(
    LINEAR_IN_PROGRESS,
  );
  lines.push("");
  lines.push(
    "Do what's asked and no more. Tasks have no project context, so don't create one, and skip any step in a skill that reads or updates it.",
  );
  lines.push("");
  lines.push(
    "The result may not be code. For a question or an investigation, give the answer first, then the evidence with links.",
  );
  if (parseSteps(card.notes).length) {
    lines.push("");
    lines.push(`The notes have a checklist. Tick each step off as you finish it: \`check ${card.id} <step number>\`.`);
  }
  lines.push("");
  lines.push(
    `When you finish, add the result to the card in one or two sentences (\`set ${card.id} --append-notes "Result: ..."\`) and flag it for me: ${flag("Result ready", "Read it in the thread, then tick the task off")}. I tick tasks off myself, so don't move the card to Done.`,
  );
  lines.push("");
  lines.push(
    `If you're blocked on me, flag the card the same way with what you need. If this turns out to be bigger than a task (several pull requests, a product decision, a rollout), stop and tell me what you found: ${flag("Bigger than a task", "Decide in the thread if it's a project")}. Clear the flag when you resume: \`clear-needs-you ${card.id}\`.`,
  );
  lines.push("");
  lines.push(
    "If the task needs no code change (an investigation or a question, for example), don't use the watch-and-fix skill. Do the work, report the result as above, and stop.",
  );
  lines.push("");
  lines.push(
    `If it does need a code change, make the smallest one that works and add the URL of any pull request you open to this card. ${watchAndFix("task")}`,
  );
  lines.push("");
  lines.push(NEVER_MESSAGE);
  return lines.join("\n");
}

// A project: keep its shared context, and see it through QA and review with the
// watch-and-fix skill, flagging the card when it's waiting on the user.
function buildProjectPrompt(card: Card, instructions: string): string {
  const lines = promptHead(card, instructions);
  lines.push("");
  lines.push(
    LINEAR_IN_PROGRESS,
  );
  lines.push("");
  lines.push(
    `This card has a project context: shared memory between the agent threads that work on it (why we do it, decisions, implementation, QA plan, monitoring, learn more, references). Before you start, read it with the corvid skill: \`context ${card.id}\`. If it has none yet, create it with \`context-init ${card.id} --type regular|bug|research\` and fill in what you learn from the ticket and links, marking what you don't know as unknown. Keep it current as you work, following the skill's "Project context" section, so the next thread starts where you stopped.`,
  );
  lines.push("");
  lines.push(
    "Before you write code, read the code around what this change touches (callers, related flows, shared helpers) and list the edge cases it has to handle. If the ticket, notes, or project context leave a gap or are ambiguous about any of them, don't guess: ask me, flagging this card as described below, and record each open question and its answer in the project context.",
  );
  lines.push("");
  lines.push(
    `Whenever you open a pull request for this work, add its URL to this card (Card ID: ${card.id}) on the Corvid board so it stays in sync.`,
  );
  lines.push("");
  lines.push(
    `Whenever something is waiting on me (a question, a review, a decision, a drafted message to send, a manual step), flag this card with the corvid skill: \`needs-you ${card.id} --reason "<what's waiting>" --action "<exactly what I should do>"\`. Keep each to one short sentence, and make the action concrete (what to do and where). Clear it as soon as nothing is waiting on me anymore: \`clear-needs-you ${card.id}\`. Don't flag the card when you're done and nothing is waiting on me.`,
  );
  lines.push("");
  lines.push(
    `${watchAndFix("project")} ${NEVER_MESSAGE}`,
  );
  return lines.join("\n");
}

// Per-browser memory of the last T3 project and worktree choice, so a card
// that has never been started in T3 defaults to them.
const T3_PROJECT_KEY = "corvid.t3Project";
const T3_WORKTREE_KEY = "corvid.t3Worktree";
function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

// The agent prompt dialog: a box for extra instructions that go into the
// prompt marked as a priority, e.g. where the user disagrees with the ticket
// or wants to steer the work before it starts. Empty is fine. The prompt is
// copied, or sent as the first message of a new T3 Code thread in the chosen
// project. ⌘↵ copies, ⌘⇧↵ starts in T3, Esc closes.
function PromptDialog({
  value,
  onChange,
  onCopy,
  onClose,
  t3,
}: {
  value: string;
  onChange: (v: string) => void;
  onCopy: () => void;
  onClose: () => void;
  t3: {
    // null while loading.
    projects: T3Project[] | null;
    error?: string;
    project: string;
    onProject: (id: string) => void;
    worktree: boolean;
    onWorktree: (on: boolean) => void;
    onStart: () => void;
    starting: boolean;
    startError?: string;
  };
}) {
  const canStart = !!t3.project && !t3.starting;
  return (
    <div
      className="prompt-dialog"
      role="dialog"
      aria-label="Agent prompt"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          if (!e.shiftKey) onCopy();
          else if (canStart) t3.onStart();
        } else if (e.key === "Escape") {
          // Close just the dialog, not the whole card.
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <label htmlFor="prompt-instructions">Additional instructions</label>
      <textarea
        id="prompt-instructions"
        autoFocus
        rows={5}
        value={value}
        placeholder="Anything you disagree with in the ticket or resources, or guidance before work starts. Marked as a priority for the agent."
        onChange={(e) => onChange(e.target.value)}
      />
      <label htmlFor="prompt-t3-project">T3 Code project</label>
      <div className="prompt-t3-row">
        <select
          id="prompt-t3-project"
          value={t3.project}
          disabled={!t3.projects?.length}
          onChange={(e) => t3.onProject(e.target.value)}
        >
          {t3.projects === null ? (
            <option value="">Loading projects…</option>
          ) : (
            <>
              <option value="">{t3.projects.length ? "Choose a project" : "No T3 projects"}</option>
              {t3.projects.map((p) => (
                <option key={p.id} value={p.id} title={p.path}>
                  {p.name}
                </option>
              ))}
            </>
          )}
        </select>
        <label className="prompt-t3-worktree" title="Run in a new git worktree from the default branch, instead of the project folder">
          <input
            type="checkbox"
            checked={t3.worktree}
            onChange={(e) => t3.onWorktree(e.target.checked)}
          />
          New worktree
        </label>
      </div>
      {(t3.startError || t3.error) && (
        <div className="prompt-t3-error" role="alert">
          {t3.startError || t3.error}
        </div>
      )}
      <div className="prompt-dialog-actions">
        <span className="hint">⌘↵ copy · ⌘⇧↵ start</span>
        <span className="spacer" />
        <button type="button" className="btn" onClick={onCopy}>
          Copy prompt
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={!canStart}
          title={t3.project ? "Start a T3 Code thread with this prompt and open it" : "Choose a T3 Code project first"}
          onClick={t3.onStart}
        >
          {t3.starting ? "Starting…" : "Start in T3"}
        </button>
      </div>
    </div>
  );
}

function EditLink({ editing, onClick }: { editing: boolean; onClick: () => void }) {
  const label = editing ? "Done editing link" : "Edit link";
  return (
    <button
      type="button"
      className="btn ghost icon-btn"
      title={label}
      aria-label={label}
      // Keep focus in the row's inputs, so clicking ✓ doesn't first end the
      // edit on blur and re-render the row under the pointer.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {editing ? "✓" : "✎"}
    </button>
  );
}

function RemoveLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="btn ghost icon-btn"
      title="Remove link"
      aria-label="Remove link"
      onClick={onClick}
    >
      ✕
    </button>
  );
}

function UnlinkAgent({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="btn ghost icon-btn detail-agent-unlink"
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      ✕
    </button>
  );
}

// Grow a textarea to fit its text; CSS max-height caps it, then it scrolls.
function useAutosize(ref: React.RefObject<HTMLTextAreaElement>, value: string) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [ref, value]);
}

// The card's detail view. Everything is shown as it reads on the card and is
// editable in place: the title and link fields are inputs styled as text, and
// notes switch to a text box on click. Edits are kept in a draft and saved
// when the view closes.
export function CardEditor({
  card,
  columns,
  doneColumn,
  todoColumn,
  nextColumnFor,
  colorTags,
  cache,
  repoNames,
  onRefreshLinks,
  agents,
  needsYou,
  needsYouLoud,
  onClearNeedsYou,
  hasContext,
  onOpenContext,
  canArchive,
  onSave,
  onCancel,
  onDelete,
  closeRef,
}: {
  card: Card;
  columns: string[];
  // Where ticking a task off moves it (archiving it if there's no Done column),
  // and where unticking it does if it was already done when opened.
  doneColumn?: string;
  todoColumn?: string;
  // The column the advance button moves a card in `column` to, if any.
  nextColumnFor: (column: string) => string | undefined;
  colorTags: Record<string, string>;
  // Fetched PR/Linear status, shown on those links' rows.
  cache: Cache;
  repoNames?: Record<string, string>;
  // Fetches fresh status for the PR/Linear links among `urls` into `cache`.
  onRefreshLinks: (urls: string[]) => void;
  agents: AgentsStatus;
  // The card's live "Needs you" message, which agents set and clear outside
  // the editor, so it's read from the board rather than this draft.
  needsYou?: NeedsYou;
  needsYouLoud: boolean;
  onClearNeedsYou: () => void;
  // Whether the card has a project context, and opens its context page (after
  // this editor saves and closes). Absent for a card not yet on the board.
  hasContext: boolean;
  onOpenContext?: () => void;
  // Whether the header offers Archive/Unarchive (false for a new card).
  canArchive: boolean;
  // Receives only the fields changed from `card`.
  onSave: (changes: Partial<Card>) => void;
  // Closes without saving (the Discard button).
  onCancel: () => void;
  onDelete: () => void;
  // Set to this editor's close(), so the parent can close it with a save (e.g.
  // when search opens another card).
  closeRef?: MutableRefObject<(() => void) | null>;
}) {
  const { m, on } = useMask();
  const [draft, setDraft] = useState<Card>({ ...card });
  const [promptCopied, setPromptCopied] = useState(false);
  const [idCopied, setIdCopied] = useState(false);
  // The Copy prompt dialog, and the extra instructions typed into it.
  const [promptOpen, setPromptOpen] = useState(false);
  const [instructions, setInstructions] = useState("");
  // Start in T3: its projects (null until loaded, on first open of the
  // dialog), the chosen one, and the request in flight.
  const [t3Projects, setT3Projects] = useState<T3Project[] | null>(null);
  const [t3ProjectsError, setT3ProjectsError] = useState<string>();
  const [t3Project, setT3Project] = useState(card.t3Project ?? readPref(T3_PROJECT_KEY) ?? "");
  const [t3Worktree, setT3Worktree] = useState(readPref(T3_WORKTREE_KEY) !== "false");
  const [t3Starting, setT3Starting] = useState(false);
  const [t3StartError, setT3StartError] = useState<string>();

  useEffect(() => {
    if (!promptOpen || t3Projects) return;
    loadT3Projects()
      .then((r) => {
        setT3Projects(r.projects);
        setT3ProjectsError(r.error);
        // Drop a remembered project T3 no longer has.
        setT3Project((p) => (r.projects.some((x) => x.id === p) ? p : ""));
      })
      .catch(() => {
        setT3Projects([]);
        setT3ProjectsError("Couldn't load T3 Code projects");
      });
  }, [promptOpen]);

  function set<K extends keyof Card>(key: K, value: Card[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  const [links, setLinks] = useState<Link[]>(card.links);
  // The link being added, not yet in `links`. The label box appears once
  // there's a URL, and pasting a URL focuses it so the link can be named
  // before it's added.
  const [newUrl, setNewUrl] = useState("");
  const [newLabel, setNewLabel] = useState("");
  // Why the last link typed in wasn't added or changed, e.g. it wasn't a URL.
  const [linkError, setLinkError] = useState<string | null>(null);
  const newUrlRef = useRef<HTMLInputElement>(null);
  const newLabelRef = useRef<HTMLInputElement>(null);
  // Set by a paste, so the label box (mounted by that render) gets focus.
  const focusLabel = useRef(false);
  // Index of the link whose edit button was clicked. Links show as text, and
  // only the one being edited shows its label and URL inputs.
  const [editingLink, setEditingLink] = useState<number | null>(null);
  // That link as it was before editing, restored if the edit isn't a URL.
  const linkBefore = useRef<Link | null>(null);
  const editUrlRef = useRef<HTMLInputElement>(null);
  // Notes show as text until clicked. `notesBefore` is their value when
  // editing started, restored by Escape.
  const [editingNotes, setEditingNotes] = useState(false);
  const notesBefore = useRef("");
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const threads = draft.threads ?? [];
  const next = nextColumnFor(draft.column);
  const task = isTask(draft);
  const done = isTaskDone(draft);

  // Show current PR/Linear status rather than whatever the last refresh left.
  useEffect(() => {
    onRefreshLinks(card.links.map((l) => l.url));
  }, []);

  const titleValue = m("cardTitles", draft.title);
  const notesValue = m("cardNotes", draft.notes ?? "");
  useAutosize(titleRef, titleValue);
  useAutosize(notesRef, editingNotes ? notesValue : "");

  useEffect(() => {
    if (focusLabel.current && newUrl) {
      focusLabel.current = false;
      newLabelRef.current?.focus();
    }
  }, [newUrl]);

  // Latest close(), for the Escape listener and the parent's closeRef.
  const closeLatest = useRef(close);
  closeLatest.current = close;
  useEffect(() => {
    if (!closeRef) return;
    closeRef.current = () => closeLatest.current();
    return () => {
      closeRef.current = null;
    };
  }, [closeRef]);

  // Close on Escape, saving any edits (same as clicking outside). Fields with
  // something of their own to cancel stop the event first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeLatest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Pasting a URL anywhere on the card outside a text field starts adding it
  // as a link, with the label box focused. A T3 Code thread id or link is
  // linked as a thread right away.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      const text = e.clipboardData?.getData("text").trim() ?? "";
      const thread = parseThreadId(text);
      const link = thread ? null : pastedLink(text);
      if (thread) {
        e.preventDefault();
        addThread(thread);
      } else if (link) {
        e.preventDefault();
        startLink(link.url, link.label);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(buildAgentPrompt(finalCard(), instructions));
      setPromptOpen(false);
      setPromptCopied(true);
      setTimeout(() => setPromptCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  }

  // Start a T3 Code thread for this card with the prompt as its first message,
  // link the thread to the card, save and close the card, and open the thread.
  async function startInT3() {
    if (!t3Project || t3Starting) return;
    setT3Starting(true);
    setT3StartError(undefined);
    const base = finalCard();
    try {
      const t = await startT3Thread({
        projectId: t3Project,
        prompt: buildAgentPrompt(base, instructions),
        title: base.title.trim() || undefined,
        worktree: t3Worktree,
      });
      writePref(T3_PROJECT_KEY, t3Project);
      writePref(T3_WORKTREE_KEY, String(t3Worktree));
      const ts = base.threads ?? [];
      onSave(
        changedFields(card, {
          ...base,
          t3Project,
          threads: ts.includes(t.threadId) ? ts : [...ts, t.threadId],
        }),
      );
      if (t.link) window.location.href = t.link;
    } catch (e) {
      setT3StartError(e instanceof Error ? e.message : String(e));
      setT3Starting(false);
    }
  }

  async function copyId() {
    try {
      await navigator.clipboard.writeText(card.id);
      setIdCopied(true);
      setTimeout(() => setIdCopied(false), 1200);
    } catch {
      /* clipboard unavailable */
    }
  }

  // A pasted Markdown link's text becomes the label, ready to edit.
  function startLink(url: string, label = "") {
    focusLabel.current = true;
    setLinkError(null);
    setNewUrl(url);
    setNewLabel(label);
  }

  // A T3 Code thread id or link typed into the link box is linked as a thread.
  // Anything else must be a link; a Markdown "[label](url)" is split up.
  function addLink() {
    const text = newUrl.trim();
    if (!text) return;
    const thread = parseThreadId(text);
    if (thread) {
      addThread(thread);
      setNewUrl("");
      setNewLabel("");
      setLinkError(null);
      return;
    }
    const link = cleanLink({ label: newLabel, url: text });
    if (!link) {
      setLinkError("That doesn't look like a link.");
      return;
    }
    setLinkError(null);
    setLinks((ls) => [...ls, link]);
    if (linkKind(link.url) !== "generic") onRefreshLinks([link.url]);
    setNewUrl("");
    setNewLabel("");
    newUrlRef.current?.focus();
  }

  // Escape in the add-link boxes clears them, if there's anything to clear,
  // instead of closing the card.
  function addLinkKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      addLink();
    } else if (e.key === "Escape" && (newUrl || newLabel)) {
      e.stopPropagation();
      setNewUrl("");
      setNewLabel("");
      setLinkError(null);
      newUrlRef.current?.focus();
    }
  }

  function updateLink(i: number, patch: Partial<Link>) {
    setLinks((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  function removeLink(i: number) {
    setLinks((ls) => ls.filter((_, j) => j !== i));
    setEditingLink(null);
  }

  function toggleEditLink(i: number) {
    if (editingLink === i) finishEditLink();
    else {
      if (editingLink !== null) finishEditLink();
      linkBefore.current = links[i] ?? null;
      setLinkError(null);
      setEditingLink(i);
    }
  }

  // The link being edited as it should be kept: cleaned up, or as it was
  // before editing if its URL isn't a link.
  function committedEdit(link: Link): Link {
    return cleanLink(link) ?? linkBefore.current ?? link;
  }

  // Leaves edit mode, fetching status if the URL is now a PR or Linear item.
  // A URL that isn't a link is put back as it was.
  function finishEditLink() {
    const i = editingLink;
    const link = i === null ? undefined : links[i];
    if (i !== null && link) {
      const kept = committedEdit(link);
      setLinkError(cleanLink(link) ? null : "That doesn't look like a link, so the URL wasn't changed.");
      setLinks((ls) => ls.map((l, j) => (j === i ? kept : l)));
      if (linkKind(kept.url) !== "generic") onRefreshLinks([kept.url]);
    }
    setEditingLink(null);
  }

  // Enter or Escape in a link being edited finishes editing (Escape without
  // closing the card).
  function editLinkKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.currentTarget.blur();
    } else if (e.key === "Escape" && editingLink !== null) {
      e.stopPropagation();
      finishEditLink();
    }
  }

  useEffect(() => {
    if (editingLink !== null) editUrlRef.current?.focus();
  }, [editingLink]);

  function startNotes() {
    if (on("cardNotes")) return;
    notesBefore.current = draft.notes ?? "";
    setEditingNotes(true);
  }

  function notesKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      setEditingNotes(false);
    } else if (e.key === "Escape") {
      // Discard just this notes edit, not the whole card.
      e.stopPropagation();
      set("notes", notesBefore.current || undefined);
      setEditingNotes(false);
    }
  }

  // Functional updates, since the window paste listener holds the first
  // render's closure.
  function addThread(id: string) {
    setDraft((d) => {
      const ts = d.threads ?? [];
      return ts.includes(id) ? d : { ...d, threads: [...ts, id] };
    });
  }

  function removeThread(id: string) {
    const rest = threads.filter((t) => t !== id);
    set("threads", rest.length ? rest : undefined);
  }

  // The card as it would be saved now.
  function finalCard(): Card {
    const final = links.map((l, i) => (i === editingLink ? committedEdit(l) : l));
    // Keep a typed-but-not-added link rather than dropping it, if it's a link.
    const typed = newUrl.trim() && !parseThreadId(newUrl) ? cleanLink({ label: newLabel, url: newUrl }) : null;
    if (typed) final.push(typed);
    const typedThread = parseThreadId(newUrl);
    const finalThreads = typedThread && !threads.includes(typedThread) ? [...threads, typedThread] : threads;
    return {
      ...draft,
      links: final.filter((l) => l.url.trim()),
      threads: finalThreads.length ? finalThreads : undefined,
    };
  }

  // Escape, a click outside, or Done: save if anything was edited, otherwise
  // just close, so an untouched new card isn't added to the board.
  function close() {
    const changes = changedFields(card, finalCard());
    if (Object.keys(changes).length) onSave(changes);
    else onCancel();
  }

  const dirty = Object.keys(changedFields(card, finalCard())).length > 0;

  // Archiving saves and closes, since the card leaves the board. Unarchiving
  // keeps the card open (saved on close), as it's usually brought back to work on.
  function toggleArchived() {
    if (draft.hidden) set("hidden", false);
    else onSave(changedFields(card, { ...finalCard(), hidden: true }));
  }

  // Ticking a task off keeps the card open, like changing its column does, and
  // clears a "Needs you" flag as on the board.
  function toggleDone() {
    if (!done) {
      if (needsYou) onClearNeedsYou();
      if (doneColumn) set("column", doneColumn);
      else set("hidden", true);
      return;
    }
    const wasDone = isTaskDone({ ...card, hidden: false });
    setDraft((d) => ({ ...d, hidden: false, column: wasDone ? todoColumn ?? d.column : card.column }));
  }

  function openContext() {
    close();
    onOpenContext?.();
  }

  // Link rows in the card's order: Linear, then PRs, then other links, each
  // keeping its index into `links`.
  const KIND_ORDER = { linear: 0, pr: 1, generic: 2 };
  const linkRows = links
    .map((l, i) => ({ l, i, kind: linkKind(l.url) }))
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);

  return (
    <div className="modal-backdrop" onClick={close}>
      <div
        className="modal card-editor"
        style={draft.color ? ({ "--card-color": draft.color } as CSSProperties) : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div className="detail-column-row">
            {!card.title && <span className="detail-new">New</span>}
            <KindPicker value={task ? "task" : "project"} onChange={(k) => set("kind", k === "task" ? k : undefined)} />
            <label className="detail-column" title="Move to another column">
              <span>in</span>
              <select value={draft.column} onChange={(e) => set("column", e.target.value)}>
                {columns.map((c) => (
                  <option key={c} value={c}>{m("columnNames", c)}</option>
                ))}
              </select>
            </label>
            {next && (
              <button
                type="button"
                className="btn advance-btn"
                title={`Move to ${m("columnNames", next)} (set in Settings > Next column)`}
                onClick={() => set("column", next)}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12h14" />
                  <path d="m13 6 6 6-6 6" />
                </svg>
                {m("columnNames", next)}
              </button>
            )}
          </div>
          <div className="modal-head-actions">
            <button
              type="button"
              className="btn ghost head-icon-btn"
              title={idCopied ? "Copied card ID" : "Copy card ID"}
              aria-label="Copy card ID"
              onClick={copyId}
            >
              {idCopied ? <CheckIcon /> : <IdCardIcon />}
            </button>
            <div className="prompt-anchor">
              <button
                type="button"
                className={`btn ghost head-icon-btn prompt-btn${promptOpen ? " active" : ""}`}
                title={promptCopied ? "Copied prompt" : "Copy the agent prompt, or start it in T3 Code"}
                aria-label="Agent prompt"
                onClick={() => setPromptOpen((o) => !o)}
              >
                {promptCopied ? <CheckIcon /> : <ClaudeLogo className="claude-logo prompt-logo" />}
              </button>
              {promptOpen && (
                <PromptDialog
                  value={instructions}
                  onChange={setInstructions}
                  onCopy={copyPrompt}
                  onClose={() => setPromptOpen(false)}
                  t3={{
                    projects: t3Projects,
                    error: t3ProjectsError,
                    project: t3Project,
                    onProject: setT3Project,
                    worktree: t3Worktree,
                    onWorktree: setT3Worktree,
                    onStart: startInT3,
                    starting: t3Starting,
                    startError: t3StartError,
                  }}
                />
              )}
            </div>
            {canArchive && (
              <button
                type="button"
                className="btn ghost head-icon-btn"
                title={draft.hidden ? "Unarchive" : "Archive"}
                aria-label={draft.hidden ? "Unarchive" : "Archive"}
                onClick={toggleArchived}
              >
                {draft.hidden ? <UnarchiveIcon /> : <ArchiveIcon />}
              </button>
            )}
          </div>
        </div>

        <div className={`detail-title-row${task && done ? " done" : ""}`}>
          {task && <TaskCheck done={done} onToggle={toggleDone} size={15} />}
          <textarea
            ref={titleRef}
            className="detail-title"
            rows={1}
            // Only a new card starts with the cursor in the title; an existing
            // one opens as a view.
            autoFocus={!card.title}
            aria-label="Title"
            value={arrows(titleValue)}
            readOnly={on("cardTitles")}
            title={on("cardTitles") ? MASKED_HINT : undefined}
            onChange={(e) => set("title", typedArrows(e.currentTarget).replace(/\n/g, " "))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            placeholder={task ? "What needs doing?" : "What are you working on?"}
          />
        </div>

        {/* Where the card already has a conversation: linked T3 Code
            threads, each with an unlink button. */}
        {threads.length > 0 && (
          <div className="detail-agents">
            {threads.map((id) => (
              <span key={id} className="detail-agent">
                <ThreadBadge id={id} status={agents.threads?.[id]} />
                <UnlinkAgent label="Unlink thread" onClick={() => removeThread(id)} />
              </span>
            ))}
          </div>
        )}

        {needsYou && (
          <NeedsYouBanner value={needsYou} loud={needsYouLoud} onClear={onClearNeedsYou} />
        )}

        <div className="detail-meta">
          {!task && (
            <div className="detail-section">
              <h3>Complexity</h3>
              <ComplexityPicker
                value={draft.complexity}
                color={draft.color}
                onChange={(c) => set("complexity", c)}
              />
            </div>
          )}
          <div className="detail-section">
            <h3>Due date</h3>
            <div className="due-picker">
              <input
                type="date"
                aria-label="Due date"
                value={draft.dueDate ?? ""}
                onChange={(e) => set("dueDate", e.target.value || undefined)}
              />
              {draft.dueDate && (
                <button
                  type="button"
                  className="btn ghost"
                  title="Clear due date"
                  aria-label="Clear due date"
                  onClick={() => set("dueDate", undefined)}
                >
                  ✕
                </button>
              )}
            </div>
          </div>
          <div className="detail-section">
            <h3>Color</h3>
            <div className="color-swatches">
              {COLORS.map((c) => {
                // Labeled colors render as a pill with the label inside.
                const label = c.value && m("colorLabels", colorTags[c.value]);
                return (
                  <button
                    key={c.name}
                    type="button"
                    title={label || c.name}
                    className={`swatch${draft.color === c.value ? " selected" : ""}${
                      c.value ? "" : " none"
                    }${label ? " labeled" : ""}`}
                    style={c.value ? { background: c.value, color: textOn(c.value) } : undefined}
                    onClick={() => set("color", c.value)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <section className="detail-section">
          <h3>{task ? "Notes and steps" : "Notes"}</h3>
          {editingNotes ? (
            <>
              <textarea
                ref={notesRef}
                autoFocus
                rows={3}
                value={notesValue}
                onChange={(e) => set("notes", e.target.value || undefined)}
                onKeyDown={notesKeyDown}
                onBlur={() => setEditingNotes(false)}
                placeholder={task ? "Add detail, or steps as a checklist:\n- [ ] First step" : "Add more detail…"}
              />
              <div className="detail-edit-actions">
                <button type="button" className="btn primary" onClick={() => setEditingNotes(false)}>
                  Done
                </button>
                <span className="hint">Markdown. ⌘↵ to finish, Esc to undo</span>
              </div>
            </>
          ) : (
            <div
              className={`detail-notes${notesValue ? "" : " empty"}`}
              role="button"
              tabIndex={0}
              title={on("cardNotes") ? MASKED_HINT : "Click to edit"}
              // Links in the notes open and a task's steps tick; anywhere else
              // starts editing.
              onClick={(e) => {
                if (!(e.target as HTMLElement).closest("a, input")) startNotes();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && e.target === e.currentTarget) {
                  e.preventDefault();
                  startNotes();
                }
              }}
            >
              {notesValue ? (
                <NotesMarkdown
                  text={notesValue}
                  onToggleStep={
                    task && !on("cardNotes") ? (i) => set("notes", toggleStep(draft.notes ?? "", i)) : undefined
                  }
                />
              ) : task ? (
                "Add notes, or steps as a checklist…"
              ) : (
                "Add notes…"
              )}
            </div>
          )}
        </section>

        <section className="detail-section">
          <h3>Links</h3>
          {linkRows.map(({ l, i, kind }) =>
            i === editingLink ? (
              <div
                key={i}
                className="link-row link-edit-row"
                onBlur={(e) => {
                  // Leaving the row (not moving between its inputs) ends editing.
                  if (!e.currentTarget.contains(e.relatedTarget)) finishEditLink();
                }}
              >
                <input
                  className="link-edit-label"
                  aria-label="Link label"
                  placeholder="Label (optional)"
                  value={arrows(m("linkLabels", l.label))}
                  readOnly={on("linkLabels")}
                  title={on("linkLabels") ? MASKED_HINT : undefined}
                  onChange={(e) => updateLink(i, { label: typedArrows(e.currentTarget) })}
                  onKeyDown={editLinkKeyDown}
                />
                <input
                  ref={editUrlRef}
                  className="link-edit-url"
                  aria-label="Link URL"
                  placeholder="https://…"
                  value={m("urls", l.url)}
                  readOnly={on("urls")}
                  title={on("urls") ? MASKED_HINT : undefined}
                  onChange={(e) => updateLink(i, { url: e.target.value })}
                  onKeyDown={editLinkKeyDown}
                />
                <EditLink editing onClick={() => toggleEditLink(i)} />
                <RemoveLink onClick={() => removeLink(i)} />
              </div>
            ) : kind === "generic" ? (
              <div key={i} className="link-row status-row">
                <GenericLine url={l.url} label={l.label} />
                <EditLink editing={false} onClick={() => toggleEditLink(i)} />
                <RemoveLink onClick={() => removeLink(i)} />
              </div>
            ) : (
              // PRs and Linear items show their live status, like on the card.
              <div key={i} className="link-row status-row">
                {kind === "pr" ? (
                  <PrLine url={l.url} status={cache.prs[l.url]} repoNames={repoNames} detailed />
                ) : (
                  <IssueLine url={l.url} status={cache.issues[l.url]} detailed />
                )}
                <EditLink editing={false} onClick={() => toggleEditLink(i)} />
                <RemoveLink onClick={() => removeLink(i)} />
              </div>
            ),
          )}
          <div className="link-add">
            <input
              ref={newUrlRef}
              aria-label="New link URL"
              placeholder="Paste a link (Slack, Notion, Figma, a PR…) or a T3 thread ID"
              value={newUrl}
              onChange={(e) => {
                setNewUrl(e.target.value);
                if (linkError) setLinkError(null);
              }}
              onPaste={(e) => {
                const text = e.clipboardData.getData("text").trim();
                if (newUrl.trim()) return;
                const thread = parseThreadId(text);
                const link = thread ? null : pastedLink(text);
                if (thread) {
                  e.preventDefault();
                  addThread(thread);
                } else if (link) {
                  e.preventDefault();
                  startLink(link.url, link.label);
                }
              }}
              onKeyDown={addLinkKeyDown}
            />
            {newUrl.trim() && (
              <input
                ref={newLabelRef}
                className="link-add-label"
                aria-label="New link label"
                placeholder="Label (optional)"
                value={arrows(newLabel)}
                onChange={(e) => setNewLabel(typedArrows(e.currentTarget))}
                onKeyDown={addLinkKeyDown}
              />
            )}
            <button type="button" className="btn" onClick={addLink} disabled={!newUrl.trim()}>
              Add
            </button>
          </div>
          {linkError && <span className="hint error">{linkError}</span>}
        </section>

        {/* Tasks don't get one, but one kept from when the card was a project
            stays reachable. */}
        {onOpenContext && (!task || hasContext) && (
          <section className="detail-section">
            <h3>Project context</h3>
            <div className="context-row">
              <span className="hint">
                {task
                  ? "Kept from when this card was a project. Agents don't use it for a task."
                  : hasContext
                    ? "The project memory agents read and keep current: decisions, implementation, QA plan, and more."
                    : "No context yet. Agents create it when they start, or you can set it up now."}
              </span>
              <button type="button" className="btn" onClick={openContext}>
                {hasContext ? "Open context" : "Set up context"}
              </button>
            </div>
          </section>
        )}

        <div className="modal-actions">
          <button className="btn danger" onClick={onDelete}>Delete</button>
          <div className="spacer" />
          {dirty && (
            <button className="btn" onClick={onCancel}>Discard changes</button>
          )}
          <button className="btn primary" onClick={close}>Done</button>
        </div>
      </div>
    </div>
  );
}
