import { Collapsible } from "@ark-ui/solid/collapsible";
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  Index,
  type JSX,
  on,
  onCleanup,
  Show,
} from "solid-js";
import { formatCount } from "./format";
import { ChevronDown } from "./icons";
import { UiLink } from "./kit/link";
import type { NavLinkEntry, NavTab } from "./nav-types";
import { scrollEdges } from "./scroll-edges";

export interface TabLinkExtras {
  readonly class: string;
  /** What goes inside the link: the label, and the live count when there is one. */
  readonly children: JSX.Element;
}

/**
 * The pages of a section as a row of tabs under the header: the tab you are on is underlined, and a
 * detail page keeps the tab it belongs to underlined. They are links between pages, not ARIA tabs: each
 * goes to its own address, so the keyboard model is Tab and Enter as everywhere else.
 *
 * `orientation="vertical"` is the Settings list: the same entries in a column beside the page, under their
 * headings. On a phone the row of tabs scrolls sideways; the Settings list does not (a row that scrolls hides
 * its later pages and has no room for the headings): it is one bar under the header, named as the list is,
 * that opens the whole list in place and closes when a page is chosen.
 */
/** The width under which the Settings list is a bar that opens (the same as the styles': 56rem). */
const NARROW = "(max-width: 56rem)";

export function SectionTabs(props: {
  /** Names the navigation for assistive technology ("Banking pages"). */
  label: string;
  tabs: readonly NavTab[];
  orientation?: "horizontal" | "vertical";
  /** Draws a link the way the application navigates (the router's link). */
  renderLink?: (entry: NavLinkEntry, extras: TabLinkExtras) => JSX.Element;
}): JSX.Element {
  // A tab is drawn once and reads its entry as the page changes (which tab is current, the count), so
  // going from one page to another does not draw the links again and a link keeps focus when it is used.
  const link = (tab: Accessor<NavTab>): JSX.Element => {
    const children = (
      <>
        {tab().label}
        <Show when={(tab().count ?? 0) > 0}>
          {/* A space, so a screen reader says "For review 8" and not "For review8". */}{" "}
          <span class="rt-sectiontab-count">{formatCount(tab().count ?? 0)}</span>
        </Show>
      </>
    );
    const extras: TabLinkExtras = { class: "rt-sectiontab", children };
    return props.renderLink ? (
      props.renderLink(
        {
          get path() {
            return tab().path;
          },
          get label() {
            return tab().label;
          },
          get count() {
            return tab().count;
          },
          get current() {
            return tab().current;
          },
        },
        extras,
      )
    ) : (
      <UiLink class={extras.class} href={tab().path} aria-current={tab().current}>
        {children}
      </UiLink>
    );
  };
  // On a phone the row scrolls sideways, and a page whose tab is far along it would open with that tab out of sight: when the page (and so the current tab) changes, the row is scrolled
  // until that tab is in it, in the middle. The row only: the page does not move. A count that changes, or a person who scrolls the row to look at the others, does not bring it back.
  let row: HTMLUListElement | undefined;
  const here = createMemo(() => props.tabs.findIndex((tab) => tab.current !== undefined));
  const bringIntoView = (index: number) => {
    if (!row?.isConnected || index < 0 || row.scrollWidth <= row.clientWidth) return;
    const active = row.querySelector<HTMLElement>("[aria-current]");
    const item = active?.closest("li") ?? row.children[index];
    if (!item) return;
    const box = row.getBoundingClientRect();
    const mine = item.getBoundingClientRect();
    if (mine.left >= box.left && mine.right <= box.right) return;
    row.scrollLeft += mine.left - box.left - (box.width - mine.width) / 2;
  };
  createEffect(
    on(here, (index) => {
      bringIntoView(index);
      // The row grows when the page's own font arrives, which would leave the tab short of the middle: once more when it has.
      void document.fonts?.ready.then(() => requestAnimationFrame(() => bringIntoView(here())));
    }),
  );
  const grouped = () =>
    props.orientation === "vertical" && props.tabs.some((tab) => tab.group !== undefined);
  // The Settings list on a phone is shut until its bar is pressed, and shut again when a page opens, so the
  // page is what is seen. Beside the page (a wide screen) it is always open and has no bar. The width is read
  // as the list is made, so the first draw is the right one at either width.
  const narrowQuery =
    props.orientation === "vertical" && typeof window !== "undefined" && window.matchMedia
      ? window.matchMedia(NARROW)
      : undefined;
  const [narrow, setNarrow] = createSignal(narrowQuery?.matches ?? false);
  if (narrowQuery) {
    const change = (event: MediaQueryListEvent) => setNarrow(event.matches);
    narrowQuery.addEventListener("change", change);
    onCleanup(() => narrowQuery.removeEventListener("change", change));
  }
  const [opened, setOpened] = createSignal(false);
  createEffect(on(here, () => setOpened(false), { defer: true }));
  const list = (): JSX.Element => (
    <ul
      ref={(element) => {
        row = element;
        scrollEdges(element);
      }}
    >
      <Index each={props.tabs}>
        {(tab, index) => (
          <>
            <Show
              when={
                props.orientation === "vertical" &&
                tab().group &&
                tab().group !== (index > 0 ? props.tabs[index - 1]?.group : undefined)
              }
            >
              <li
                class="rt-sectiontabs-group"
                data-first={index === 0 ? "" : undefined}
                aria-hidden="true"
              >
                {tab().group}
              </li>
            </Show>
            <li>{link(tab)}</li>
          </>
        )}
      </Index>
    </ul>
  );
  return (
    <nav
      class="rt-sectiontabs"
      data-orientation={props.orientation ?? "horizontal"}
      data-grouped={grouped() ? "" : undefined}
      aria-label={props.label}
    >
      <Show when={props.orientation === "vertical"} fallback={list()}>
        <Collapsible.Root
          class="rt-sectiontabs-fold"
          open={!narrow() || opened()}
          onOpenChange={(details) => {
            if (narrow()) setOpened(details.open);
          }}
        >
          <Collapsible.Trigger class="rt-sectiontabs-toggle">
            {props.label}
            <ChevronDown aria-hidden="true" />
          </Collapsible.Trigger>
          <Collapsible.Content class="rt-sectiontabs-list">{list()}</Collapsible.Content>
        </Collapsible.Root>
      </Show>
    </nav>
  );
}
