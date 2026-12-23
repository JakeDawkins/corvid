import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import type { Mounted } from "pele/lazy";
import { parseSteps } from "./checklist";

// Context tabs are Markdown written by agents and by hand. They render as
// GitHub-flavored Markdown, sanitized, with three additions: ```mermaid blocks
// become diagrams, status words in table cells become colored chips, and
// headings get ids for the section index.

// HTML comments hold the outline's guidance, so they never render.
export function stripComments(md: string): string {
  return md.replace(/<!--[\s\S]*?-->/g, "");
}

// DOMPurify's default URI rule, plus t3code:// (thread links) and slack://.
const ALLOWED_URI =
  /^(?:(?:https?|mailto|tel|t3code|slack):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

function sanitize(html: string): string {
  return DOMPurify.sanitize(html, { ALLOWED_URI_REGEXP: ALLOWED_URI });
}

// `breaks` keeps single newlines as line breaks, for card notes written as
// plain text before they rendered as Markdown.
export function renderMarkdown(md: string, breaks = false): string {
  return sanitize(marked.parse(stripComments(md), { async: false, gfm: true, breaks }) as string);
}

export function renderInline(md: string): string {
  return sanitize(marked.parseInline(md, { async: false, gfm: true }) as string);
}

// Chip color for a status word in a table cell: QA checks, delivery state,
// decision and monitoring status. Anything else stays plain text.
const STATUS_CLASS: Record<string, string> = {
  pass: "ok",
  passed: "ok",
  done: "ok",
  fixed: "ok",
  settled: "ok",
  active: "ok",
  complete: "ok",
  fail: "bad",
  failed: "bad",
  blocked: "bad",
  "not done": "bad",
  partial: "run",
  "partial or mock": "run",
  "in progress": "run",
  open: "run",
  proposed: "run",
  planned: "run",
  "worked around": "run",
  "not run": "muted",
  "not started": "muted",
  skipped: "muted",
  deferred: "muted",
  reversed: "muted",
  stopped: "muted",
};

export function statusClass(text: string): string | undefined {
  return STATUS_CLASS[text.trim().replace(/\.$/, "").toLowerCase()];
}

export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section"
  );
}

// Counts of each QA status in tables that have a Status column, e.g. the QA
// plan's checklist. Run logs ("Result") and issues ("State") don't count.
export function countStatuses(md: string, statuses: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  const want = new Map(statuses.map((s) => [s.toLowerCase(), s]));
  for (const t of marked.lexer(stripComments(md))) {
    if (t.type !== "table") continue;
    const col = (t.header as { text: string }[]).findIndex((h) => h.text.trim().toLowerCase() === "status");
    if (col === -1) continue;
    for (const row of t.rows as { text: string }[][]) {
      const s = want.get((row[col]?.text ?? "").replace(/[*_`]/g, "").trim().toLowerCase());
      if (s) counts[s] = (counts[s] ?? 0) + 1;
    }
  }
  return counts;
}

// Pele renders the diagram and its colors come from CSS variables, so theme
// switches need no re-render. mountAsync loads only the diagram type in use and
// re-lays out the diagram when its box resizes.
function renderMermaid(pre: HTMLElement, code: string): () => void {
  const box = document.createElement("div");
  box.className = "mermaid-diagram";
  pre.replaceWith(box);
  let mounted: Mounted | undefined;
  let gone = false;
  const showError = (e: unknown) => {
    mounted?.destroy();
    box.className = "mermaid-error";
    box.textContent = `Diagram error: ${e instanceof Error ? e.message : String(e)}\n\n${code}`;
  };
  import("pele/lazy")
    .then(({ mountAsync }) => mountAsync(box, code, { onError: showError }))
    .then((m) => {
      mounted = m;
      if (gone) m.destroy();
      else if (m.error) showError(m.error);
    })
    .catch(showError);
  return () => {
    gone = true;
    mounted?.destroy();
  };
}

export type Heading = { id: string; text: string; level: number };

export function Markdown({
  text,
  className = "",
  onHeadings,
  breaks = false,
  headingIds = true,
}: {
  text: string;
  className?: string;
  // Receives the rendered h2 and h3 headings, with the ids given to them.
  onHeadings?: (headings: Heading[]) => void;
  breaks?: boolean;
  // Off for card notes, so their headings don't collide with the ids of the
  // context tab shown on the same page.
  headingIds?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => renderMarkdown(text, breaks), [text, breaks]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    for (const a of el.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      if (/^https?:/i.test(a.getAttribute("href") ?? "")) {
        a.target = "_blank";
        a.rel = "noreferrer";
      }
    }
    for (const td of el.querySelectorAll("td")) {
      if (td.querySelector(".status-chip")) continue;
      const cls = statusClass(td.textContent ?? "");
      if (!cls) continue;
      const chip = document.createElement("span");
      chip.className = `status-chip ${cls}`;
      chip.append(...td.childNodes);
      td.append(chip);
    }
    const diagrams = [...el.querySelectorAll<HTMLElement>("pre > code.language-mermaid")].map((code) =>
      renderMermaid(code.parentElement!, code.textContent ?? ""),
    );
    const used = new Set<string>();
    const headings: Heading[] = [];
    for (const h of headingIds ? el.querySelectorAll<HTMLElement>("h2, h3") : []) {
      let id = `s-${slug(h.textContent ?? "")}`;
      for (let n = 2; used.has(id); n++) id = `s-${slug(h.textContent ?? "")}-${n}`;
      used.add(id);
      h.id = id;
      headings.push({ id, text: h.textContent ?? "", level: h.tagName === "H2" ? 2 : 3 });
    }
    onHeadings?.(headings);
    return () => diagrams.forEach((destroy) => destroy());
  }, [html]);

  return <div ref={ref} className={`markdown ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

// A card's notes: Markdown the user wrote, set apart from the app's own text by
// a left rule, with headings kept close to body size. `clamp` caps the height
// (the board card and the context page summary) and fades the cut-off edge
// only when the notes actually overflow.
export function NotesMarkdown({
  text,
  clamp = false,
  onOverflow,
  onToggleStep,
}: {
  text: string;
  clamp?: boolean;
  // Makes checklist items tickable, called with the clicked one's index.
  onToggleStep?: (index: number) => void;
  // Told whether the clamped notes are cut off, e.g. to offer "Show all".
  onOverflow?: (overflowing: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !clamp) return setOverflowing(false);
    const check = () => setOverflowing(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [text, clamp]);

  useLayoutEffect(() => onOverflow?.(overflowing), [overflowing]);

  // Rendered checkboxes start disabled. Enable them only if they line up with
  // the parsed steps, so a click can't tick the wrong one.
  const canToggle = !!onToggleStep;
  const checkboxes = () => [...(ref.current?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [])];
  useLayoutEffect(() => {
    if (!canToggle) return;
    const boxes = checkboxes();
    if (boxes.length === parseSteps(text).length) for (const b of boxes) b.disabled = false;
  }, [text, canToggle]);

  return (
    <div
      ref={ref}
      className={`notes-md${clamp ? " clamped" : ""}${overflowing ? " overflowing" : ""}`}
      onClick={(e) => {
        const i = checkboxes().indexOf(e.target as HTMLInputElement);
        if (i >= 0) onToggleStep?.(i);
      }}
    >
      <Markdown text={text} breaks headingIds={false} />
    </div>
  );
}
