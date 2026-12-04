import { Pagination } from "@ark-ui/solid/pagination";
import { For } from "solid-js";
import { ChevronLeft, ChevronRight } from "./icons";
import { useUi } from "./locale";

/**
 * The pages of a list, at its foot: the page numbers with the one you are on marked, an arrow at each end,
 * and a gap where pages are left out ("1 … 4 5 6 … 12"). It is Ark's pagination whole (root, triggers, items,
 * ellipsis), so the keyboard, the names and `aria-current` are Ark's. On a phone there is no room for the
 * numbers, and the position is said in words between the arrows ("Page 5 of 12").
 */
export function Pager(props: {
  count: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}) {
  const ui = useUi();
  const pages = () => Math.max(1, Math.ceil(props.count / props.pageSize));
  return (
    <Pagination.Root
      count={props.count}
      pageSize={props.pageSize}
      page={props.page}
      siblingCount={1}
      onPageChange={(detail) => props.onPageChange(detail.page)}
      translations={{
        rootLabel: ui.messages.pager.label,
        prevTriggerLabel: ui.messages.pager.previous,
        nextTriggerLabel: ui.messages.pager.next,
        itemLabel: (details) => ui.messages.pager.position(details.page, details.totalPages),
      }}
      class="rt-pager"
    >
      <Pagination.PrevTrigger class="rt-pager-step">
        <ChevronLeft class="rt-dir-icon" aria-hidden="true" />
      </Pagination.PrevTrigger>
      <span class="rt-pager-position">{ui.messages.pager.position(props.page, pages())}</span>
      <Pagination.Context>
        {(pagination) => (
          <For each={pagination().pages}>
            {(page, index) =>
              page.type === "page" ? (
                <Pagination.Item {...page} class="rt-pager-item">
                  {page.value}
                </Pagination.Item>
              ) : (
                <Pagination.Ellipsis index={index()} class="rt-pager-gap">
                  &#8230;
                </Pagination.Ellipsis>
              )
            }
          </For>
        )}
      </Pagination.Context>
      <Pagination.NextTrigger class="rt-pager-step">
        <ChevronRight class="rt-dir-icon" aria-hidden="true" />
      </Pagination.NextTrigger>
    </Pagination.Root>
  );
}
