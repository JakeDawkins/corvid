// A task's steps: the Markdown checklist items ("- [ ] step") in its notes, so
// they need no field of their own and agents can write them as plain text. The
// tracker's `check` command mirrors this parser.
export type Step = { line: number; text: string; done: boolean };

const STEP_RE = /^(\s*(?:[-*+]|\d{1,9}[.)])\s+\[)([ xX])(\]\s+)(\S.*)$/;

// Steps in order, skipping ones inside code fences.
export function parseSteps(notes = ""): Step[] {
  const steps: Step[] = [];
  let fence: string | null = null;
  notes.split("\n").forEach((l, line) => {
    const mark = l.match(/^\s*(```|~~~)/)?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (fence === mark) fence = null;
      return;
    }
    const m = fence ? null : l.match(STEP_RE);
    if (m) steps.push({ line, text: m[4].trim(), done: m[2] !== " " });
  });
  return steps;
}

// The notes without their steps, e.g. the result an agent added at the end.
export function withoutSteps(notes = ""): string {
  const lines = new Set(parseSteps(notes).map((s) => s.line));
  return notes
    .split("\n")
    .filter((_, i) => !lines.has(i))
    .join("\n")
    .trim();
}

// The notes with step `index` ticked or unticked.
export function toggleStep(notes: string, index: number): string {
  const step = parseSteps(notes)[index];
  if (!step) return notes;
  const lines = notes.split("\n");
  lines[step.line] = lines[step.line].replace(STEP_RE, `$1${step.done ? " " : "x"}$3$4`);
  return lines.join("\n");
}
