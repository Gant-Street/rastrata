import { Popover } from "@ark-ui/solid/popover";
import { createEffect, createMemo, createSignal, For, type JSX, on, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { ToneMarker } from "../kit";
import { UiLink } from "../kit/link";
import { FloatingPortal } from "../portal";
import { readinessOf, type TaxCheckItem } from "./logic";
import type { TaxCheckView } from "./types";
import { words } from "./words";

type RenderLink = (href: string, children: JSX.Element) => JSX.Element;

/** One row of the checklist: an orange cell for what to review, a tick for what is done and nothing for what
 * is left, the check's name (with "Not yet" or "Could not be checked" in grey when it is not done), its one
 * sentence, and a link that names what it fixes. A link to the screen already open is left out. */
function ChecklistItem(props: {
  item: TaxCheckItem;
  link: RenderLink;
  currentHref?: string | undefined;
}) {
  const state = () =>
    props.item.severity === "attention"
      ? "attention"
      : props.item.status === "ok"
        ? "done"
        : props.item.status === "unknown"
          ? "unknown"
          : "todo";
  const showFix = () => Boolean(props.item.href) && props.item.href !== props.currentHref;
  return (
    <li class="rt-tax-check" data-state={state()} data-check={props.item.key}>
      <span class="rt-tax-check-marker">
        <Show when={state() === "attention"}>
          <ToneMarker tone="attention" />
        </Show>
        <Show when={state() === "done"}>
          <ToneMarker tone="calm" passed announce={false} />
        </Show>
      </span>
      <div>
        <p class="rt-tax-check-title">
          <strong>{props.item.title}</strong>
          <Show
            when={state() !== "done"}
            fallback={<span class="rt-sr-only">, {words.checkDone}</span>}
          >
            <Show when={state() !== "attention"}>
              {" "}
              <span class="rt-tax-check-status">
                {state() === "unknown" ? words.checkUnknown : words.checkNotYet}
              </span>
            </Show>
          </Show>
        </p>
        <p class="rt-tax-check-detail">{props.item.detail}</p>
        <Show when={showFix()}>
          <p class="rt-tax-check-fix">{props.link(props.item.href as string, props.item.fix)}</p>
        </Show>
      </div>
    </li>
  );
}

/** What to know before a year's figures are relied on, as one line under the row of choices.
 *
 * - When something would change the figures (transactions waiting for review, accounts with no tax line),
 *   the line says how many, beside an orange cell. Nothing else is orange, so a normal book shows none.
 * - Otherwise it says, in ink, how many checks are done, with no mark; the year is ready only when every one
 *   is, and then it has a tick.
 * - Either way one button, "Checklist", opens the checklist (its name for a screen reader keeps the count):
 *   what to review first, then the good practice still to do
 *   (close the months, reconcile, decide the 1099 vendors), then what is done, each with a link that names
 *   what it fixes, and under them the facts about the figures.
 *
 * `quiet` names the checks this screen lists but does not count (the sales tax check on its own screen,
 * and on any screen when the account holds nothing). A check that could not be made is never shown as
 * done. The strip keeps its place while the checks are read again and says when the read failed. */
export function TaxReadiness(props: {
  checks: readonly TaxCheckView[];
  /** The tax year the checks are about, said in their sentences. */
  year: number;
  state: "ready" | "loading" | "error";
  onRetry?: (() => void) | undefined;
  /** A link for a check's fix, so the application can use its router. */
  renderLink?: RenderLink | undefined;
  /** The address of the screen open now, so the checklist never links to it. */
  currentHref?: string | undefined;
  quiet?: readonly string[] | undefined;
  /** Facts this screen says elsewhere (the form's draft status, in the worksheet's caption). */
  omitNotes?: readonly string[] | undefined;
  /** Start with the checklist open (stories and tests). */
  defaultOpen?: boolean | undefined;
}) {
  const [open, setOpen] = createSignal(props.defaultOpen ?? false);
  const view = createMemo(() =>
    readinessOf(props.checks, props.year, { quiet: props.quiet, omitNotes: props.omitNotes }),
  );
  // Following a link closes the checklist: a link to another tool changes the tab in place, and any other
  // leaves the page.
  createEffect(
    on(
      () => props.currentHref,
      () => setOpen(false),
      { defer: true },
    ),
  );
  const link: RenderLink = (href, children) =>
    props.renderLink ? props.renderLink(href, children) : <UiLink href={href}>{children}</UiLink>;
  const items = () => [...view().attention, ...view().open, ...view().done];
  const count = () => view().attention.length;
  return (
    <section
      class="rt-tax-readiness"
      aria-label={words.checksRegion}
      data-attention={count() > 0 ? "" : undefined}
      aria-busy={props.state === "loading" ? true : undefined}
      data-facts=""
    >
      <Show
        when={props.checks.length > 0}
        fallback={
          <Show
            when={props.state === "error"}
            fallback={
              <p class="rt-tax-readiness-status" role="status">
                {words.checksLoading}
              </p>
            }
          >
            <p class="rt-tax-readiness-status" role="alert">
              {words.checksFailed}
            </p>
            <Show when={props.onRetry}>
              <Button
                variant="quiet"
                size="sm"
                label={words.retry}
                onClick={() => props.onRetry?.()}
              />
            </Show>
          </Show>
        }
      >
        <p class="rt-tax-readiness-status">
          <Show
            when={count() > 0}
            fallback={
              <Show
                when={view().doneCount >= view().total}
                fallback={words.checksDone(view().doneCount, view().total, props.year)}
              >
                <ToneMarker tone="calm" passed announce={false} />
                {words.readyFor(props.year)}
              </Show>
            }
          >
            <ToneMarker tone="attention" />
            {words.itemsToReview(count())}
          </Show>
        </p>
        <Show when={props.state === "error"}>
          <span class="rt-tax-readiness-stale">{words.checksNotCurrent}</span>
          <Show when={props.onRetry}>
            <Button
              variant="quiet"
              size="sm"
              label={words.retry}
              onClick={() => props.onRetry?.()}
            />
          </Show>
        </Show>
        <Show when={view().total > 0 || view().notes.length > 0}>
          <Popover.Root
            lazyMount
            unmountOnExit
            open={open()}
            onOpenChange={(detail) => setOpen(detail.open)}
            positioning={{ strategy: "fixed", placement: "bottom-end", gutter: 6, flip: true }}
          >
            <Popover.Trigger
              {...buttonAttrs({ variant: "secondary", size: "sm" })}
              aria-label={
                view().total > 0 ? words.checklistCount(view().doneCount, view().total) : undefined
              }
            >
              {words.checklist}
            </Popover.Trigger>
            <FloatingPortal>
              <Popover.Positioner>
                <Popover.Content class="rt-popup rt-tax-checklist-popup rt-theme">
                  <Popover.Title class="rt-tax-checklist-title">
                    {words.checklistTitle}
                  </Popover.Title>
                  <Show when={items().length > 0}>
                    <ul class="rt-tax-checklist">
                      <For each={items()}>
                        {(item) => (
                          <ChecklistItem item={item} link={link} currentHref={props.currentHref} />
                        )}
                      </For>
                    </ul>
                  </Show>
                  <Show when={view().notes.length > 0}>
                    <ul class="rt-tax-about" aria-label={words.notesLabel}>
                      <For each={view().notes}>
                        {(item) => (
                          <li data-check={item.key}>
                            <p>{item.detail}</p>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                </Popover.Content>
              </Popover.Positioner>
            </FloatingPortal>
          </Popover.Root>
        </Show>
      </Show>
    </section>
  );
}
