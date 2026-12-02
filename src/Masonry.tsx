import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";

// A column's card list for Settings > Column layout > Wrap. Cards keep the
// width they'd have in a one-lane column, and the list uses as few lanes as fit
// its cards in the height the column has, so a long column grows sideways
// instead of scrolling. Each card goes under whichever lane is shortest so far
// (the leftmost on a tie), so the first cards fill the top row left to right
// and earlier cards sit higher up.
//
// Cards are positioned absolutely rather than moved between lane elements, so
// they aren't remounted when they change lane. Layout reruns whenever a card,
// the list or the column's container resizes (a card added, the window
// resized). The list never scrolls sideways, and scrolls down only when a single
// card is taller than the column's space, so no scrollbars show otherwise.
export function Masonry({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    const column = el?.parentElement;
    const container = column?.parentElement;
    if (!el || !column || !container) return;

    const place = () => {
      const items = Array.from(el.children) as HTMLElement[];
      const cs = getComputedStyle(el);
      const gap = parseFloat(cs.rowGap) || 0;
      const padX = parseFloat(cs.paddingLeft) || 0;
      const padY = parseFloat(cs.paddingTop) || 0;
      const colCs = getComputedStyle(column);
      const border = (parseFloat(colCs.borderLeftWidth) || 0) + (parseFloat(colCs.borderRightWidth) || 0);
      // One lane's width: a one-lane column's width less its border and padding.
      const laneWidth = parseFloat(colCs.getPropertyValue("--column-width")) - border - 2 * padX;
      for (const item of items) item.style.width = `${laneWidth}px`;
      // Fractional heights: rounding them down would leave the list a fraction
      // of a pixel short of its cards.
      const heights = items.map((item) => item.getBoundingClientRect().height);

      // Height the list can take: the column's container, less the column's
      // own header and border, less the list's padding. The chrome is summed
      // from the column's other children, not taken from the column's height,
      // since a column stretched to the board's height is taller than them.
      const contCs = getComputedStyle(container);
      const columnMax =
        container.clientHeight - (parseFloat(contCs.paddingTop) || 0) - (parseFloat(contCs.paddingBottom) || 0);
      let chrome = (parseFloat(colCs.borderTopWidth) || 0) + (parseFloat(colCs.borderBottomWidth) || 0);
      for (const child of Array.from(column.children)) {
        if (child !== el) chrome += child.getBoundingClientRect().height;
      }
      const maxHeight = columnMax - chrome - 2 * padY;

      // Fewest lanes whose tallest lane fits; if none fits, the fewest that
      // reach the shortest possible height.
      const layout = (lanes: number) => {
        const tops: number[] = [];
        const laneOf: number[] = [];
        const filled: number[] = Array(lanes).fill(0);
        for (const h of heights) {
          const lane = filled.indexOf(Math.min(...filled));
          laneOf.push(lane);
          tops.push(filled[lane]);
          filled[lane] += h + gap;
        }
        return { lanes, laneOf, tops, height: Math.max(0, Math.max(...filled) - gap) };
      };
      let best = layout(1);
      for (let lanes = 2; best.height > maxHeight && lanes <= items.length; lanes++) {
        const next = layout(lanes);
        if (next.height < best.height) best = next;
      }

      items.forEach((item, i) => {
        item.style.left = `${padX + best.laneOf[i] * (laneWidth + gap)}px`;
        item.style.top = `${padY + best.tops[i]}px`;
      });
      const width = best.lanes * laneWidth + (best.lanes - 1) * gap + 2 * padX;
      el.style.height = `${best.height + 2 * padY}px`;
      // Half a pixel of slack for rounding in the column's own height. When it
      // does scroll, widen the list by the scrollbar so it doesn't cover cards.
      const scrolls = best.height > maxHeight + 0.5;
      el.style.overflowY = scrolls ? "auto" : "hidden";
      el.style.width = `${width}px`;
      if (scrolls) el.style.width = `${width + el.offsetWidth - el.clientWidth}px`;
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(container);
    for (const item of Array.from(el.children)) observer.observe(item);
    return () => observer.disconnect();
  });

  return (
    <div className="cards masonry" ref={ref}>
      {children}
    </div>
  );
}
