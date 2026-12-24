import { Collapsible } from "@ark-ui/solid/collapsible";
import { createSignal, createUniqueId, For, type JSX, Show } from "solid-js";
import { PageSkeleton } from "./skeleton";
import { Button, buttonAttrs } from "./button";
import { ChevronRight } from "./icons";
import { EmptyState } from "./kit/empty-state";
import { UiLink } from "./kit/link";
import { ToneMarker } from "./kit/tone-marker";
import type { NeedRowView } from "./home-types";
import { homeWords } from "./home-words";

const words = homeWords.needs;

/** "Needs you": the few things a person has to do, each one sentence. A row is the link, as in an index
 * list: its marker, its sentence and a chevron, the whole row the target, and its verb said to a screen
 * reader after the sentence. It says it is checking while the facts are read, says what it could not
 * check (with no count over the list then, since the count is not known), and says "nothing needs you"
 * only when every check was read and none found anything. A new book has nothing to check, so it is not a
 * list of warnings. */
export function NeedsYou(props: {
  rows: readonly NeedRowView[];
  /** How many things need a person, shown or not. */
  total: number;
  /** How many of them are not shown. */
  hidden: number;
  /** The rows that did not fit: "Show 2 more" opens them in place. Without them the count is said. */
  more?: readonly NeedRowView[] | undefined;
  state: "loading" | "ready";
  /** What could not be checked, in a sentence, or null. */
  unread?: string | null | undefined;
  onRetry?: () => void;
  /** The book has nothing in it yet. */
  isNew?: boolean;
  /** Where the empty sentence is said: a heading level for the section's own title. */
  headingLevel?: 2 | 3;
}): JSX.Element {
  const headingId = createUniqueId();
  const [moreOpen, setMoreOpen] = createSignal(false);
  const empty = () => props.rows.length === 0 && !props.unread;
  // While a check could not be read, how many need the person is not known, so no figure is said.
  const counted = () => props.state === "ready" && props.total > 0 && !props.unread;
  const sheetTone = () =>
    props.unread ? "problem" : props.state === "ready" && props.total > 0 ? "attention" : undefined;
  return (
    <section
      class="rt-sheet rt-needs"
      data-tone={sheetTone()}
      aria-labelledby={headingId}
      aria-busy={props.state === "loading"}
    >
      <div class="rt-needs-head">
        <Heading
          level={props.headingLevel ?? 2}
          id={headingId}
          ariaLabel={counted() ? `${words.heading}, ${props.total}` : undefined}
        >
          {words.heading}
        </Heading>
        <Show when={counted()}>
          <p class="rt-needs-count" aria-hidden="true">
            {props.total}
          </p>
        </Show>
      </div>
      <Show
        when={props.state === "ready"}
        fallback={<PageSkeleton shape="rows" label={words.checking} />}
      >
        <Show when={props.unread}>
          {(text) => (
            <div class="rt-need rt-need-unread" data-tone="problem" role="alert">
              <ToneMarker tone="problem" />
              <p class="rt-need-text">{text()}</p>
              <Show when={props.onRetry}>
                <Button
                  variant="secondary"
                  size="sm"
                  label={words.unreadVerb}
                  onClick={() => props.onRetry?.()}
                />
              </Show>
            </div>
          )}
        </Show>
        <Show
          when={!empty()}
          fallback={
            <Show
              when={props.isNew}
              fallback={
                <EmptyState live mark="caught-up" tone="accomplished" title={words.noneTitle}>
                  {words.none}
                </EmptyState>
              }
            >
              <EmptyState live mark="ready-inbox" title={words.noneYetTitle}>
                {words.noneYet}
              </EmptyState>
            </Show>
          }
        >
          <Show when={props.rows.length > 0}>
            <ul class="rt-needs-list" aria-label={words.listLabel}>
              <For each={props.rows}>{(row) => <NeedRow row={row} />}</For>
            </ul>
          </Show>
        </Show>
        <Show
          when={(props.more?.length ?? 0) > 0}
          fallback={
            <Show when={props.hidden > 0}>
              <p class="rt-needs-more">{words.more(props.hidden)}</p>
            </Show>
          }
        >
          {/* Five rows by default; the rest open in place, under them, and fold back. */}
          <Collapsible.Root
            class="rt-needs-fold"
            open={moreOpen()}
            onOpenChange={(detail) => setMoreOpen(detail.open)}
            lazyMount
            unmountOnExit
          >
            <Collapsible.Content>
              <ul class="rt-needs-list rt-needs-list-more" aria-label={words.moreLabel}>
                <For each={props.more}>{(row) => <NeedRow row={row} />}</For>
              </ul>
            </Collapsible.Content>
            <Collapsible.Trigger {...buttonAttrs({ variant: "quiet", size: "sm" })}>
              {moreOpen() ? words.showFewer : words.showMore(props.more?.length ?? 0)}
            </Collapsible.Trigger>
          </Collapsible.Root>
        </Show>
      </Show>
    </section>
  );
}

function NeedRow(props: { row: NeedRowView }): JSX.Element {
  return (
    <li class="rt-need" data-tone={props.row.tone} data-need={props.row.id}>
      <UiLink class="rt-need-link" href={props.row.href}>
        <ToneMarker tone={props.row.tone} />
        <span class="rt-need-text">
          {props.row.text}
          <span class="rt-sr-only"> {props.row.verb}</span>
        </span>
        <ChevronRight aria-hidden="true" />
      </UiLink>
    </li>
  );
}

function Heading(props: {
  level: 2 | 3;
  id: string;
  ariaLabel?: string | undefined;
  children: JSX.Element;
}): JSX.Element {
  return props.level === 2 ? (
    <h2 id={props.id} class="rt-home-heading" aria-label={props.ariaLabel}>
      {props.children}
    </h2>
  ) : (
    <h3 id={props.id} class="rt-home-heading" aria-label={props.ariaLabel}>
      {props.children}
    </h3>
  );
}
