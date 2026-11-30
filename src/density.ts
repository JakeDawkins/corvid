import { useEffect, useState } from "react";

// Board density, column width and column layout, per-browser display
// preferences kept in localStorage (like the theme). Each sets a <html data-*>
// attribute: styles.css maps density to text size and card spacing, and column
// width to the board's column width. index.html applies the stored density and
// width before first paint so the board doesn't jump on load. Column layout is
// read by App, which renders the board as a masonry grid when it's "wrap".
export type Density = "compact" | "default" | "comfortable";
export type ColumnWidth = "narrow" | "default" | "wide";
export type ColumnLayout = "scroll" | "wrap";

export const DENSITIES: { value: Density; label: string }[] = [
  { value: "compact", label: "Compact" },
  { value: "default", label: "Default" },
  { value: "comfortable", label: "Comfortable" },
];

export const COLUMN_WIDTHS: { value: ColumnWidth; label: string }[] = [
  { value: "narrow", label: "Narrow" },
  { value: "default", label: "Default" },
  { value: "wide", label: "Wide" },
];

// Scroll keeps every column on one row and scrolls sideways. Wrap packs them
// into rows that fit the window and scrolls down instead.
export const COLUMN_LAYOUTS: { value: ColumnLayout; label: string }[] = [
  { value: "scroll", label: "Scroll" },
  { value: "wrap", label: "Wrap" },
];

// A stored choice from `options`, falling back to `fallback`, mirrored onto
// <html data-{attr}>.
function useDisplayPref<T extends string>(
  key: string,
  attr: string,
  options: { value: T }[],
  fallback = "default" as T,
) {
  const [value, setValue] = useState<T>(() => {
    const v = localStorage.getItem(key);
    return options.find((o) => o.value === v)?.value ?? fallback;
  });
  useEffect(() => {
    localStorage.setItem(key, value);
    document.documentElement.dataset[attr] = value;
  }, [key, attr, value]);
  return [value, setValue] as const;
}

export const useDensity = () => useDisplayPref("corvid_density_v1", "density", DENSITIES);
export const useColumnWidth = () =>
  useDisplayPref("corvid_column_width_v1", "columnWidth", COLUMN_WIDTHS);
export const useColumnLayout = () =>
  useDisplayPref<ColumnLayout>("corvid_column_layout_v1", "columnLayout", COLUMN_LAYOUTS, "scroll");
