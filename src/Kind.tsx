import type { CardKind } from "./types";
import { CheckIcon } from "./icons";

export type KindFilter = "all" | CardKind;

const FILTERS: { value: KindFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "project", label: "Projects" },
  { value: "task", label: "Tasks" },
];

const KINDS: { value: CardKind; label: string; hint: string }[] = [
  { value: "project", label: "Project", hint: "Has a size and a project context" },
  { value: "task", label: "Task", hint: "One small thing to do and tick off, with no size or project context" },
];

// The header's board filter: every card, or just one kind.
export function KindFilterPicker({ value, onChange }: { value: KindFilter; onChange: (v: KindFilter) => void }) {
  return (
    <div className="segmented kind-segmented" role="group" aria-label="Cards to show">
      {FILTERS.map((f) => (
        <button
          key={f.value}
          type="button"
          aria-pressed={value === f.value}
          className={`segmented-option${value === f.value ? " selected" : ""}`}
          onClick={() => onChange(f.value)}
        >
          {f.label}
        </button>
      ))}
    </div>
  );
}

// The card editor's Project / Task switch.
export function KindPicker({ value, onChange }: { value: CardKind; onChange: (v: CardKind) => void }) {
  return (
    <div className="segmented kind-segmented" role="group" aria-label="Card kind">
      {KINDS.map((k) => (
        <button
          key={k.value}
          type="button"
          title={k.hint}
          aria-pressed={value === k.value}
          className={`segmented-option${value === k.value ? " selected" : ""}`}
          onClick={() => onChange(k.value)}
        >
          {k.label}
        </button>
      ))}
    </div>
  );
}

// The box that ticks a task off.
export function TaskCheck({ done, onToggle, size = 11 }: { done: boolean; onToggle: () => void; size?: number }) {
  const label = done ? "Mark not done" : "Mark done";
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={label}
      title={label}
      className={`task-check${done ? " done" : ""}`}
      onClick={onToggle}
    >
      <CheckIcon size={size} />
    </button>
  );
}
