import { Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { EmptyState } from "../kit";
import { UiLink } from "../kit/link";
import type { InboxCountsView, InboxTab } from "./types";
import { words } from "./words";

/** Why the list is empty: one sentence, and only what is true. A book with nothing imported says so; the
 * page's header already offers the import, so the one button here is the other way in (connect a bank,
 * where the service can keep a connection). "You are caught up" is said only when there were transactions
 * and every one has been decided, never for a book nobody has imported into, and never for a list a
 * filter emptied. It says what is not in the books yet: transactions reviewed and waiting to be posted
 * (with the way to them), and the bank's pending holds, which come here once they settle. */
export function InboxEmpty(props: {
  tab: InboxTab;
  counts: InboxCountsView;
  /** A search or a filter is narrowing the list. */
  filtered: boolean;
  /** Where to connect a bank; absent where the service cannot keep a connection. */
  connectHref?: string | undefined;
  /** Ready to post, for "Show them" under "All caught up". Left out, nothing is offered there. */
  readyHref?: string | undefined;
  onShowReady?: ((event: MouseEvent) => void) | undefined;
  /** The bank's pending holds showing under the message. */
  pending?: number | undefined;
  onClearFilters: () => void;
}) {
  const ready = () => props.counts.postable ?? props.counts.drafted;
  return (
    <div class="rt-inbox-empty">
      <Show
        when={props.counts.total > 0}
        fallback={
          <EmptyState
            mark="ready-inbox"
            title={words.newBookTitle}
            {...(props.connectHref
              ? {
                  action: (
                    <UiLink
                      {...buttonAttrs({ variant: "primary", size: "md" })}
                      href={props.connectHref}
                    >
                      {words.connectBank}
                    </UiLink>
                  ),
                }
              : {})}
          >
            {props.connectHref ? words.newBookBody : words.newBookBodyImportOnly}
          </EmptyState>
        }
      >
        <Show
          when={!props.filtered}
          fallback={
            <EmptyState
              live
              mark="filter-empty"
              title={words.noMatchesTitle}
              action={
                <Button
                  variant="secondary"
                  label={words.clearFilters}
                  onClick={props.onClearFilters}
                />
              }
            >
              {words.noMatchesBody}
            </EmptyState>
          }
        >
          <Show
            when={props.tab === "review"}
            fallback={<EmptyState live>{words.tabEmpty[props.tab]}</EmptyState>}
          >
            <EmptyState
              live
              mark="caught-up"
              tone="accomplished"
              title={words.caughtUpTitle}
              {...(ready() > 0 && props.readyHref
                ? {
                    action: (
                      <UiLink
                        {...buttonAttrs({ variant: "secondary", size: "sm" })}
                        href={props.readyHref}
                        onClick={(event) => props.onShowReady?.(event)}
                      >
                        {words.showReady}
                      </UiLink>
                    ),
                  }
                : {})}
            >
              {words.caughtUpBody}
              <Show when={(props.pending ?? 0) > 0}>
                {" "}
                {words.pendingWaiting(props.pending ?? 0)}
              </Show>
              <Show when={ready() > 0}> {words.readyWaiting(ready())}</Show>
            </EmptyState>
          </Show>
        </Show>
      </Show>
    </div>
  );
}
