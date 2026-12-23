import type { Card } from "./types";
import { DONE_MATCH } from "./columns";

export const isTask = (card: Card) => card.kind === "task";

// A task is done when it's in the Done column or archived.
export const isTaskDone = (card: Card) => card.hidden || DONE_MATCH.test(card.column);

// Set a card's change timestamps for an edit from `prev` (undefined for a new
// card) to `next`: updatedAt always, createdAt for a new card, and archivedAt
// when it's archived (dropped when it's unarchived).
export function stamp(prev: Card | undefined, next: Card): Card {
  const now = new Date().toISOString();
  const out: Card = { ...next, updatedAt: now };
  if (!prev) out.createdAt ??= now;
  if (out.hidden && !prev?.hidden) out.archivedAt = now;
  if (!out.hidden) delete out.archivedAt;
  return out;
}

// `card` with `changes` applied and its timestamps updated.
export function editCard(card: Card, changes: Partial<Card>): Card {
  return stamp(card, { ...card, ...changes });
}

// Archived column order: most recently archived first, then cards with no
// archivedAt (archived before it existed). Ties keep their board order (the sort is stable).
export function byArchivedAt(a: Card, b: Card): number {
  if (!a.archivedAt || !b.archivedAt) return (a.archivedAt ? 0 : 1) - (b.archivedAt ? 0 : 1);
  return a.archivedAt < b.archivedAt ? 1 : a.archivedAt > b.archivedAt ? -1 : 0;
}
