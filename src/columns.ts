import { COLUMN_COLORS, isHexColor } from "./colors";

// Cards added from the inbox land at the TOP of this column (matched
// case-insensitively), falling back to the first column.
export const BACKLOG_MATCH = /^backlog$/i;
// Cards quick-added from a pasted link land at the TOP of this column, falling
// back to the Backlog column.
export const TODO_MATCH = /^to[\s-]?do$/i;
// Ticking a task off moves it to this column. With none on the board, it's
// archived instead.
export const DONE_MATCH = /^(done|completed?|finished)$/i;
// The "Suggested by Claude" column is surfaced through a toolbar popover rather
// than as a permanent board column.
export const CLAUDE_MATCH = /claude/i;

// Where the card detail view's advance button sends a card in `current`: the
// column set in Settings > Next column, else the next column on the board
// (skipping the suggestions column). Undefined when there's nowhere to go: the
// last column, or one whose next column is set to none ("").
export function nextColumn(
  columns: string[],
  current: string,
  nextColumns?: Record<string, string>,
): string | undefined {
  const set = nextColumns?.[current];
  if (set === "") return undefined;
  if (set && set !== current && columns.includes(set)) return set;
  const board = columns.filter((c) => !CLAUDE_MATCH.test(c));
  const i = board.indexOf(current);
  return i >= 0 && i < board.length - 1 ? board[i + 1] : undefined;
}

// Settings > Column colors value that turns a column's color off.
export const NO_COLUMN_COLOR = "none";

const preset = (name: string) => COLUMN_COLORS.find((c) => c.name === name)!.value;

// Default colors by what a column's name suggests it holds, checked in order.
const ROLE_COLORS: [RegExp, string][] = [
  [/backlog|icebox|someday|later|idea/i, "Gray"],
  [/done|complete|shipped|merged|closed|released|finished/i, "Green"],
  [/block|stuck/i, "Red"],
  [/wait|hold|pending|paused/i, "Pink"],
  [/review|qa\b|test|verif|feedback/i, "Purple"],
  [/progress|doing|wip|active|working|started/i, "Yellow"],
  [/today|\bnow\b|priority|urgent/i, "Orange"],
  [/to[\s-]?do|next|ready|planned|up next/i, "Blue"],
];
// For names that match no role, by the column's position on the board.
const FALLBACK_COLORS = ["Blue", "Teal", "Purple", "Pink", "Orange", "Green", "Yellow", "Red"];

export function defaultColumnColor(name: string, index: number): string {
  const role = ROLE_COLORS.find(([re]) => re.test(name));
  return preset(role ? role[1] : FALLBACK_COLORS[index % FALLBACK_COLORS.length]);
}

// The color a board column is drawn with: the one set in Settings > Column
// colors, else its default. Undefined when the color is turned off. `index` is
// the column's position among the board columns (the suggestions column
// excluded), so a column's default doesn't change with focus mode.
export function columnColor(
  name: string,
  index: number,
  colors?: Record<string, string>,
): string | undefined {
  const set = colors?.[name];
  if (set === NO_COLUMN_COLOR) return undefined;
  return isHexColor(set) ? set : defaultColumnColor(name, index);
}
