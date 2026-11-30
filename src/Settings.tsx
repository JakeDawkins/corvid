import { useEffect, useRef, useState } from "react";
import { BACKLOG_MATCH, CLAUDE_MATCH, NO_COLUMN_COLOR, TODO_MATCH, columnColor, defaultColumnColor, nextColumn } from "./columns";
import { loadVercelProjects } from "./api";
import { COLORS, COLUMN_COLORS, textOn } from "./colors";
import { COLUMN_LAYOUTS, COLUMN_WIDTHS, DENSITIES } from "./density";
import type { ColumnLayout, ColumnWidth, Density } from "./density";
import { DEFAULT_DUE_THRESHOLDS } from "./Due";
import { hasName } from "./links";
import { MASK_CATEGORIES, categoryOn, useMask } from "./mask";
import type { MaskSettings } from "./mask";
import { THEMES } from "./theme";
import type { Theme } from "./theme";
import type { DueThresholds, VercelProject } from "./types";

// Why a proposed column name can't be used, or null if it's fine. `current` is
// the column being renamed, so keeping (or re-casing) its own name is allowed.
function nameError(next: string, columns: string[], current?: string): string | null {
  if (!next) return "Name can't be empty.";
  if (columns.some((c) => c !== current && c.toLowerCase() === next.toLowerCase()))
    return "A column with that name already exists.";
  return null;
}

export function Settings({
  columns,
  cardCounts,
  onRenameColumn,
  onAddColumn,
  onDeleteColumn,
  onMoveColumn,
  needsYouColumns,
  onSetNeedsYouColumn,
  highlightedColumns,
  onSetHighlightedColumn,
  focusColumns,
  onSetFocusColumn,
  nextColumns,
  onSetNextColumn,
  columnColors,
  onSetColumnColor,
  dueThresholds,
  onSetDueThresholds,
  hiddenRepos,
  knownRepos,
  onSetRepoHidden,
  hiddenVercelProjects,
  onSetProjectHidden,
  colorTags,
  onSetColorTag,
  maskSettings,
  onSetMaskSettings,
  theme,
  onSetTheme,
  density,
  onSetDensity,
  columnWidth,
  onSetColumnWidth,
  columnLayout,
  onSetColumnLayout,
  onExport,
  onImport,
  onClose,
}: {
  columns: string[];
  // Cards per column, archived cards included.
  cardCounts: Record<string, number>;
  onRenameColumn: (from: string, to: string) => void;
  onAddColumn: (name: string) => void;
  onDeleteColumn: (name: string) => void;
  onMoveColumn: (name: string, delta: -1 | 1) => void;
  needsYouColumns: string[];
  onSetNeedsYouColumn: (column: string, loud: boolean) => void;
  highlightedColumns: string[];
  onSetHighlightedColumn: (column: string, on: boolean) => void;
  focusColumns: string[];
  onSetFocusColumn: (column: string, on: boolean) => void;
  nextColumns: Record<string, string>;
  // A column name, "" for none, or undefined for the next column on the board.
  onSetNextColumn: (column: string, target: string | undefined) => void;
  columnColors: Record<string, string>;
  // A "#rrggbb" color, "none" for no color, or undefined for the default.
  onSetColumnColor: (column: string, color: string | undefined) => void;
  dueThresholds?: DueThresholds;
  onSetDueThresholds: (t: DueThresholds) => void;
  hiddenRepos: string[];
  // "owner/repo" slugs seen on the board, offered as suggestions.
  knownRepos: string[];
  onSetRepoHidden: (repo: string, hidden: boolean) => void;
  hiddenVercelProjects: string[];
  onSetProjectHidden: (name: string, hidden: boolean) => void;
  colorTags: Record<string, string>;
  onSetColorTag: (color: string, name: string) => void;
  maskSettings: MaskSettings;
  onSetMaskSettings: (s: MaskSettings) => void;
  theme: Theme;
  onSetTheme: (t: Theme) => void;
  density: Density;
  onSetDensity: (d: Density) => void;
  columnWidth: ColumnWidth;
  onSetColumnWidth: (w: ColumnWidth) => void;
  columnLayout: ColumnLayout;
  onSetColumnLayout: (l: ColumnLayout) => void;
  onExport: () => void;
  // Replaces the whole board with the file's contents.
  onImport: (file: File) => void;
  onClose: () => void;
}) {
  const [newName, setNewName] = useState("");
  const next = newName.trim();
  const addError = next ? nameError(next, columns) : null;

  return (
    <aside className="sidebar settings-sidebar">
      <div className="sidebar-head">
        <h2>Settings</h2>
        <button className="btn ghost" onClick={onClose} title="Close">✕</button>
      </div>

      <div className="sidebar-body">
        <section className="settings-section">
          <h3>Appearance</h3>
          <p className="hint">Saved in this browser. System follows your OS light/dark setting.</p>
          <Segmented label="Theme" options={THEMES} value={theme} onChange={onSetTheme} />
          <p className="hint settings-subhint">Density sets the text size and card spacing.</p>
          <Segmented label="Density" options={DENSITIES} value={density} onChange={onSetDensity} />
          <p className="hint settings-subhint">Column width of the board.</p>
          <Segmented
            label="Column width"
            options={COLUMN_WIDTHS}
            value={columnWidth}
            onChange={onSetColumnWidth}
          />
          <p className="hint settings-subhint">
            Scroll keeps each column one card wide and scrolls its cards. Wrap spreads a column's
            cards into side-by-side lanes when they don't fit the height, in order from left to right,
            then down.
          </p>
          <Segmented
            label="Column layout"
            options={COLUMN_LAYOUTS}
            value={columnLayout}
            onChange={onSetColumnLayout}
          />
        </section>

        <section className="settings-section">
          <h3>Columns</h3>
          <p className="hint">
            Columns appear on the board in this order. Renaming a column keeps all of its cards in it.
            Only empty columns can be deleted.
          </p>
          {columns.map((col, i) => (
            // Keyed by name so the row resets to the new name after a rename.
            <ColumnRow
              key={col}
              name={col}
              index={i}
              columns={columns}
              cardCount={cardCounts[col] ?? 0}
              onRename={onRenameColumn}
              onDelete={onDeleteColumn}
              onMove={onMoveColumn}
            />
          ))}
          <form
            className="settings-row settings-add"
            onSubmit={(e) => {
              e.preventDefault();
              if (next && !addError) {
                onAddColumn(next);
                setNewName("");
              }
            }}
          >
            <div className="settings-row-main">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="New column name"
                aria-label="New column name"
              />
              <button type="submit" className="btn" disabled={!next || !!addError}>
                Add column
              </button>
            </div>
            {addError && <span className="hint error">{addError}</span>}
          </form>
        </section>

        <ColumnColors
          // The suggestions column lives in its own popover, not on the board.
          columns={columns.filter((c) => !CLAUDE_MATCH.test(c))}
          colors={columnColors}
          onSet={onSetColumnColor}
        />
        <NextColumns columns={columns} nextColumns={nextColumns} onSet={onSetNextColumn} />
        <ColumnPicker
          title="Highlighted columns"
          hint="Selected columns sit in a full-height lane so they stand out on the board."
          // The suggestions column lives in its own popover, not on the board.
          columns={columns.filter((c) => !CLAUDE_MATCH.test(c))}
          selected={highlightedColumns}
          onSet={onSetHighlightedColumn}
        />
        <ColumnPicker
          title="Focused columns"
          hint="The focus button in the header hides every column except the ones selected here."
          columns={columns.filter((c) => !CLAUDE_MATCH.test(c))}
          selected={focusColumns}
          onSet={onSetFocusColumn}
        />
        <ColumnPicker
          title="Needs you"
          hint="Agents flag a card when they stop and something is waiting on you. Flags stand out in the columns selected here and are muted everywhere else."
          columns={columns}
          selected={needsYouColumns}
          onSet={onSetNeedsYouColumn}
        />
        <DueDates thresholds={dueThresholds ?? DEFAULT_DUE_THRESHOLDS} onChange={onSetDueThresholds} />
        <MaskedMode settings={maskSettings} onChange={onSetMaskSettings} />
        <ColorLabels tags={colorTags} onSetTag={onSetColorTag} />
        <HiddenRepos hidden={hiddenRepos} known={knownRepos} onSetHidden={onSetRepoHidden} />
        <HiddenVercelProjects hidden={hiddenVercelProjects} onSetHidden={onSetProjectHidden} />
        <ImportExport onExport={onExport} onImport={onImport} />
      </div>
    </aside>
  );
}

// Single-choice control drawn as a row of joined buttons.
function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={`segmented-option${value === o.value ? " selected" : ""}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function ImportExport({
  onExport,
  onImport,
}: {
  onExport: () => void;
  onImport: (file: File) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <section className="settings-section">
      <h3>Import and export</h3>
      <p className="hint">
        Export downloads the whole board as JSON. Importing a file replaces the current board with
        its contents.
      </p>
      <div className="settings-row-main">
        <button className="btn" onClick={onExport}>Export</button>
        <button className="btn" onClick={() => fileInput.current?.click()}>Import</button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImport(f);
            e.target.value = "";
          }}
        />
      </div>
    </section>
  );
}

// Value of the "next column on the board" option; real column names can't
// collide with it in practice.
const NEXT_DEFAULT = "\u0000default";

// Where each column's cards go from the advance button in the card detail
// view. Unset columns follow board order.
function NextColumns({
  columns,
  nextColumns,
  onSet,
}: {
  columns: string[];
  nextColumns: Record<string, string>;
  onSet: (column: string, target: string | undefined) => void;
}) {
  const { m } = useMask();
  return (
    <section className="settings-section">
      <h3>Next column</h3>
      <p className="hint">
        The arrow button next to the column picker in a card's detail view moves the card to the
        column picked here. The default is the next column on the board. None hides the button.
      </p>
      {columns.map((col) => {
        const fallback = nextColumn(columns, col);
        const set = nextColumns[col];
        const value = set === undefined || (set && !columns.includes(set)) ? NEXT_DEFAULT : set;
        return (
          <div className="settings-row" key={col}>
            <label className="settings-row-main settings-next">
              <span className="settings-name">{m("columnNames", col)}</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14" />
                <path d="m13 6 6 6-6 6" />
              </svg>
              <select
                value={value}
                aria-label={`Next column after ${m("columnNames", col)}`}
                onChange={(e) =>
                  onSet(col, e.target.value === NEXT_DEFAULT ? undefined : e.target.value)
                }
              >
                <option value={NEXT_DEFAULT}>
                  {fallback ? `${m("columnNames", fallback)} (default)` : "None (default)"}
                </option>
                {columns
                  .filter((c) => c !== col)
                  .map((c) => (
                    <option key={c} value={c}>{m("columnNames", c)}</option>
                  ))}
                <option value="">None</option>
              </select>
            </label>
          </div>
        );
      })}
    </section>
  );
}

// Each board column's color: a preset, a custom color, or none. A column left
// alone gets a default from its name, and Reset goes back to it.
function ColumnColors({
  columns,
  colors,
  onSet,
}: {
  columns: string[];
  colors: Record<string, string>;
  onSet: (column: string, color: string | undefined) => void;
}) {
  const { m } = useMask();
  return (
    <section className="settings-section">
      <h3>Column colors</h3>
      <p className="hint">
        A column's header is drawn in its color and its body in a lighter tint, so columns are easy
        to tell apart. Header text turns black or white to stay readable. Columns you haven't set
        get a color from their name.
      </p>
      {columns.map((col, i) => {
        const current = columnColor(col, i, colors);
        const isSet = colors[col] !== undefined;
        const custom = current && !COLUMN_COLORS.some((c) => c.value === current) ? current : undefined;
        const name = m("columnNames", col);
        return (
          <div className="settings-row" key={col}>
            <div className="settings-row-main settings-column-color">
              <span className="settings-name">{name}</span>
              {isSet && (
                <button
                  type="button"
                  className="btn ghost settings-reset"
                  onClick={() => onSet(col, undefined)}
                  title={`Back to the default color for ${name}`}
                >
                  Reset
                </button>
              )}
            </div>
            <div className="color-swatches small" role="radiogroup" aria-label={`Color for ${name}`}>
              <button
                type="button"
                role="radio"
                aria-checked={!current}
                className={`swatch none${!current ? " selected" : ""}`}
                title="None"
                onClick={() => onSet(col, NO_COLUMN_COLOR)}
              />
              {COLUMN_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={current === c.value}
                  className={`swatch${current === c.value ? " selected" : ""}`}
                  style={{ background: c.value }}
                  title={c.value === defaultColumnColor(col, i) ? `${c.name} (default)` : c.name}
                  onClick={() => onSet(col, c.value)}
                />
              ))}
              {/* Any color, from the system picker. Shows the chosen color once set. */}
              <label
                className={`swatch custom${custom ? " selected" : ""}`}
                style={custom ? { background: custom, color: textOn(custom) } : undefined}
                title="Custom color"
              >
                <input
                  type="color"
                  value={current ?? defaultColumnColor(col, i)}
                  onChange={(e) => onSet(col, e.target.value)}
                  aria-label={`Custom color for ${name}`}
                />
              </label>
            </div>
          </div>
        );
      })}
    </section>
  );
}

// When a card's due date pill turns urgent (red) or soon (amber). Past the soon
// threshold it just shows the days left.
function DueDates({
  thresholds,
  onChange,
}: {
  thresholds: DueThresholds;
  onChange: (t: DueThresholds) => void;
}) {
  return (
    <section className="settings-section">
      <h3>Due dates</h3>
      <p className="hint">
        Cards with a due date show the days left. They turn red within the urgent window and amber
        within the soon window. Overdue cards are always red.
      </p>
      <DayCount
        tone="urgent"
        value={thresholds.urgentDays}
        // Soon can't end before urgent does, so it moves up with it.
        onChange={(n) => onChange({ urgentDays: n, soonDays: Math.max(n, thresholds.soonDays) })}
      />
      <DayCount
        tone="soon"
        value={thresholds.soonDays}
        onChange={(n) => onChange({ urgentDays: Math.min(n, thresholds.urgentDays), soonDays: n })}
      />
      <p className="hint">0 means due today, 1 means today or tomorrow.</p>
    </section>
  );
}

// One threshold row. Keeps its own text so the box can be cleared while
// typing; only whole numbers from 0 to 365 are saved.
function DayCount({
  tone,
  value,
  onChange,
}: {
  tone: "urgent" | "soon";
  value: number;
  onChange: (n: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <div className="settings-row">
      <label className="settings-row-main settings-due">
        <span className={`due-badge ${tone}`}>{tone === "urgent" ? "Urgent" : "Soon"}</span>
        <span className="settings-name">when due within</span>
        <input
          type="number"
          min={0}
          max={365}
          step={1}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value !== "" && Number.isInteger(n) && n >= 0 && n <= 365) onChange(n);
          }}
          onBlur={() => setText(String(value))}
          aria-label={`${tone === "urgent" ? "Urgent" : "Soon"} when due within this many days`}
        />
        <span className="settings-due-unit">{value === 1 ? "day" : "days"}</span>
      </label>
    </div>
  );
}

// A section with one toggle chip per column, for per-column settings.
function ColumnPicker({
  title,
  hint,
  columns,
  selected,
  onSet,
}: {
  title: string;
  hint: string;
  columns: string[];
  selected: string[];
  onSet: (column: string, on: boolean) => void;
}) {
  const { m } = useMask();
  return (
    <section className="settings-section">
      <h3>{title}</h3>
      <p className="hint">{hint}</p>
      <div className="settings-pills">
        {columns.map((col) => {
          const on = selected.includes(col);
          return (
            <Chip key={col} on={on} onToggle={() => onSet(col, !on)}>
              {m("columnNames", col)}
            </Chip>
          );
        })}
      </div>
    </section>
  );
}

// An on/off toggle drawn as a pill; on shows an accent tint and a check.
function Chip({
  on,
  onToggle,
  children,
}: {
  on: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={`chip${on ? " selected" : ""}`}
      aria-pressed={on}
      onClick={onToggle}
    >
      {on && (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      )}
      {children}
    </button>
  );
}

function MaskedMode({
  settings,
  onChange,
}: {
  settings: MaskSettings;
  onChange: (s: MaskSettings) => void;
}) {
  return (
    <section className="settings-section">
      <h3>Masked mode</h3>
      <p className="hint">
        Swaps sensitive text for placeholder words so the board can be shared in screenshots. Your
        data isn't changed. Press Shift+M anywhere to toggle it.
      </p>
      <div className="settings-pills">
        <Chip on={settings.enabled} onToggle={() => onChange({ ...settings, enabled: !settings.enabled })}>
          Mask sensitive text
        </Chip>
      </div>
      <details className="settings-details">
        <summary>Choose what to mask</summary>
        <div className="settings-pills">
          {MASK_CATEGORIES.map((c) => {
            const on = categoryOn(settings, c.key);
            return (
              <Chip
                key={c.key}
                on={on}
                onToggle={() => onChange({ ...settings, categories: { ...settings.categories, [c.key]: !on } })}
              >
                {c.label}
              </Chip>
            );
          })}
        </div>
      </details>
    </section>
  );
}

function ColorLabels({
  tags,
  onSetTag,
}: {
  tags: Record<string, string>;
  onSetTag: (color: string, name: string) => void;
}) {
  const { m, on } = useMask();
  return (
    <section className="settings-section">
      <h3>Color labels</h3>
      <p className="hint">A label is shown on every card using that color. Leave blank for no label.</p>
      {COLORS.filter((c) => c.value).map((c) => (
        <div className="settings-row" key={c.value}>
          <div className="settings-row-main settings-color">
            <span className="swatch" style={{ background: c.value }} aria-hidden="true" />
            <input
              value={m("colorLabels", tags[c.value!] ?? "")}
              readOnly={on("colorLabels")}
              onChange={(e) => onSetTag(c.value!, e.target.value)}
              placeholder={`Label for ${c.name.toLowerCase()} (e.g. sales)`}
              aria-label={`Label for ${c.name}`}
            />
          </div>
        </div>
      ))}
    </section>
  );
}

// Accepts "owner/repo" or any github.com URL inside the repo.
function parseRepo(input: string): string | null {
  const m = input.trim().match(/^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

function HiddenRepos({
  hidden,
  known,
  onSetHidden,
}: {
  hidden: string[];
  known: string[];
  onSetHidden: (repo: string, hidden: boolean) => void;
}) {
  const { m } = useMask();
  const [value, setValue] = useState("");
  const repo = parseRepo(value);
  const error = !value.trim()
    ? null
    : !repo
      ? 'Enter a repo as "owner/repo" or paste a GitHub link.'
      : hasName(hidden, repo)
        ? "That repo is already hidden."
        : null;

  return (
    <section className="settings-section">
      <h3>Hidden repositories</h3>
      <p className="hint">Open PRs from these repos are left out of My work.</p>
      {hidden.length === 0 && <p className="hint">No hidden repositories.</p>}
      {hidden.map((r) => (
        <div className="settings-row" key={r}>
          <div className="settings-row-main">
            <span className="settings-name">{m("repoNames", r)}</span>
            <button type="button" className="btn" onClick={() => onSetHidden(r, false)}>
              Unhide
            </button>
          </div>
        </div>
      ))}
      <form
        className="settings-row settings-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (repo && !error) {
            onSetHidden(repo, true);
            setValue("");
          }
        }}
      >
        <div className="settings-row-main">
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="owner/repo"
            aria-label="Repository to hide"
            list="known-repos"
          />
          <datalist id="known-repos">
            {known
              .filter((r) => !hasName(hidden, r))
              .map((r) => (
                <option key={r} value={r} />
              ))}
          </datalist>
          <button type="submit" className="btn" disabled={!repo || !!error}>
            Hide repo
          </button>
        </div>
        {error && <span className="hint error">{error}</span>}
      </form>
    </section>
  );
}

function HiddenVercelProjects({
  hidden,
  onSetHidden,
}: {
  hidden: string[];
  onSetHidden: (name: string, hidden: boolean) => void;
}) {
  const { m } = useMask();
  const [projects, setProjects] = useState<VercelProject[] | null>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    loadVercelProjects().then(({ projects, error }) => {
      setProjects(projects);
      setError(error);
    });
  }, []);

  // Names in the data file that no loaded project matches (renamed, deleted, or
  // Vercel unreachable), so they can still be unhidden.
  const unmatched = hidden.filter((n) => !projects?.some((p) => p.name.toLowerCase() === n.toLowerCase()));

  return (
    <section className="settings-section">
      <h3>Vercel projects</h3>
      <p className="hint">Click a project to show or hide it in Deployments.</p>
      {error && <p className="hint error">{error}</p>}
      {projects === null ? (
        <p className="hint">Loading…</p>
      ) : (
        <div className="settings-pills">
          {projects.map((p) => {
            const on = !hasName(hidden, p.name);
            return (
              <button
                key={p.id}
                className={`pill${on ? " active" : ""}`}
                onClick={() => onSetHidden(p.name, on)}
                title={on ? "Hide" : "Show"}
              >
                {m("repoNames", p.name)}
              </button>
            );
          })}
          {unmatched.map((n) => (
            <button
              key={n}
              className="pill"
              onClick={() => onSetHidden(n, false)}
              title="Not found in Vercel. Click to remove from the hidden list."
            >
              {m("repoNames", n)}
            </button>
          ))}
          {projects.length === 0 && unmatched.length === 0 && !error && (
            <p className="hint">No Vercel projects.</p>
          )}
        </div>
      )}
    </section>
  );
}

function ColumnRow({
  name,
  index,
  columns,
  cardCount,
  onRename,
  onDelete,
  onMove,
}: {
  name: string;
  index: number;
  columns: string[];
  cardCount: number;
  onRename: (from: string, to: string) => void;
  onDelete: (name: string) => void;
  onMove: (name: string, delta: -1 | 1) => void;
}) {
  const { m, on } = useMask();
  const [value, setValue] = useState(name);
  const next = value.trim();
  const changed = next !== name;
  const error = nameError(next, columns, name);
  const deleteBlocked =
    cardCount > 0
      ? `Move or delete its ${cardCount} card${cardCount === 1 ? "" : "s"} (including archived ones) before deleting this column.`
      : columns.length === 1
        ? "The board needs at least one column."
        : null;

  // Columns whose special behavior is tied to their name.
  let hint: string | null = null;
  if (CLAUDE_MATCH.test(name) && index === 0) {
    hint = "New cards fall back to the first column when there's no Backlog or Todo column, so keep a regular column above this one.";
  } else if (CLAUDE_MATCH.test(name)) {
    hint = CLAUDE_MATCH.test(next)
      ? 'Shown in the Suggested popover while its name contains "claude". The suggested-tasks routine writes to it by name.'
      : 'Without "claude" in the name, this becomes a regular board column and the suggested-tasks routine can\'t find it.';
  } else if (BACKLOG_MATCH.test(name)) {
    hint = BACKLOG_MATCH.test(next)
      ? "My work cards land here."
      : 'My work cards land here only while it\'s named "Backlog"; otherwise they go to the first column.';
  } else if (TODO_MATCH.test(name)) {
    hint = TODO_MATCH.test(next)
      ? "Quick-added cards land at the top of this column."
      : 'Quick-added cards land here only while it\'s named "Todo"; otherwise they go to Backlog.';
  }

  return (
    <form
      className="settings-row"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed && !error) onRename(name, next);
      }}
    >
      <div className="settings-row-main">
        <div className="settings-reorder">
          <button
            type="button"
            className="btn ghost"
            disabled={index === 0}
            onClick={() => onMove(name, -1)}
            title="Move up"
            aria-label={`Move ${m("columnNames", name)} up`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="18 15 12 9 6 15" />
            </svg>
          </button>
          <button
            type="button"
            className="btn ghost"
            disabled={index === columns.length - 1}
            onClick={() => onMove(name, 1)}
            title="Move down"
            aria-label={`Move ${m("columnNames", name)} down`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
        </div>
        <input
          value={m("columnNames", value)}
          readOnly={on("columnNames")}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setValue(name);
          }}
          aria-label={`Rename column ${m("columnNames", name)}`}
        />
        <button type="submit" className="btn primary" disabled={!changed || !!error}>
          Rename
        </button>
        {/* Title lives on a wrapper: disabled buttons don't reliably show tooltips. */}
        <span title={deleteBlocked ?? `Delete "${name}"`}>
          <button
            type="button"
            className="btn danger"
            disabled={!!deleteBlocked}
            onClick={() => onDelete(name)}
          >
            Delete
          </button>
        </span>
      </div>
      {changed && error ? (
        <span className="hint error">{error}</span>
      ) : (
        hint && <span className="hint">{hint}</span>
      )}
    </form>
  );
}
