import { onCleanup } from "solid-js";

/**
 * A region that scrolls sideways says that it does: while more of it sits past an edge, that edge carries a shadow
 * (a table) or a fade (a row of tabs), and it goes when there is no more that way. Phones and Macs hide scrollbars,
 * so without it a column or a tab past the edge looks as if it were not there.
 *
 * Used as a ref on the element that scrolls: `<section class="rt-table-scroll" ref={scrollEdges}>`. It marks the
 * element `data-edges`, and sets `data-more-start` while something sits before what shows and `data-more-end` while
 * something sits after it. The sides are logical, so a right-to-left page reads the same. The styles are in base.css.
 */
export function scrollEdges(element: HTMLElement): void {
  element.setAttribute("data-edges", "");
  let frame = 0;
  const mark = (name: string, on: boolean) => {
    if (element.hasAttribute(name) !== on) element.toggleAttribute(name, on);
  };
  const measure = () => {
    frame = 0;
    // scrollLeft runs negative on a right-to-left page; its size is how far from the start the view is.
    const from = Math.abs(element.scrollLeft);
    const room = element.scrollWidth - element.clientWidth;
    mark("data-more-start", from > 1);
    mark("data-more-end", room - from > 1);
  };
  const update = () => {
    if (frame === 0) frame = requestAnimationFrame(measure);
  };
  element.addEventListener("scroll", update, { passive: true });
  // What is inside can grow without the region changing size (a column added, a font arriving), so each child is
  // watched as well as the region.
  const sizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
  const watch = () => {
    if (!sizes) return;
    sizes.disconnect();
    sizes.observe(element);
    for (const child of element.children) {
      // Positioned decorations such as Ark's tab indicator (`data-part="indicator"`) are sized
      // synchronously inside Ark/Zag's own ResizeObserver on the tab triggers and never affect
      // scrollWidth; observing them at the same DOM depth causes WebKit to report a ResizeObserver loop.
      if (child.getAttribute("data-part") === "indicator") continue;
      sizes.observe(child);
    }
  };
  const children =
    typeof MutationObserver === "undefined" ? undefined : new MutationObserver(watch);
  children?.observe(element, { childList: true });
  // The ref runs before the children are in place: watch them once they are.
  queueMicrotask(watch);
  onCleanup(() => {
    element.removeEventListener("scroll", update);
    sizes?.disconnect();
    children?.disconnect();
    if (frame !== 0) cancelAnimationFrame(frame);
  });
}

/**
 * Scrolls a row of tabs (the row only, never the page) until its selected tab is in it, in the middle, when that tab
 * sits partly or wholly past an edge. A row that fits, or a tab already in view, is left where it is.
 */
export function revealSelected(row: HTMLElement | undefined, selector = "[data-selected]"): void {
  if (!row?.isConnected || row.scrollWidth <= row.clientWidth) return;
  const item = row.querySelector<HTMLElement>(selector);
  if (!item) return;
  const box = row.getBoundingClientRect();
  const mine = item.getBoundingClientRect();
  if (mine.left >= box.left && mine.right <= box.right) return;
  row.scrollLeft += mine.left - box.left - (box.width - mine.width) / 2;
}
