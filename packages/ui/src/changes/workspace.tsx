import { Match, Show, Switch } from "solid-js";
import { Button } from "../button";
import { formatInstant } from "../format";
import { EmptyState } from "../kit/empty-state";
import { Notice } from "../notice";
import { PageHeader } from "../page-header";
import { Pager } from "../pager";
import { PageSkeleton } from "../skeleton";
import { ChangeList } from "./change-list";
import { type ChangeOpenEntry, ChangeOpenEntryContext } from "./change-row";
import { ChangesFilters } from "./filters";
import {
  emptyKind,
  groupByDay,
  isCaller,
  makerName,
  type MarkVerdict,
  markVerdict,
  unreadSources,
} from "./logic";
import { ChangesNotes, UnreadNotice } from "./notes";
import { ReviewBar } from "./review-bar";
import { ChangesSummary } from "./summary";
import type { ChangeListView, ChangesLoad, LookState, MakerView, SubjectView } from "./types";
import { type ChangesScreenState, filtersActive } from "./url-state";
import { words } from "./words";

const NOT_NOW: MarkVerdict = { ok: false, reason: "nothing" };

export interface ChangesWorkspaceProps {
  load: ChangesLoad;
  busy?: boolean | undefined;
  list: ChangeListView | undefined;
  failure?: string | undefined;
  state: ChangesScreenState;
  today: string;
  timeZone?: string | undefined;
  look: LookState;
  titleRef?: ((element: HTMLHeadingElement) => void) | undefined;
  onChange: (patch: Partial<ChangesScreenState>) => void;
  onClear: () => void;
  onRetry: () => void;
  onReload: () => void;
  onLook: () => void;
  hrefFor: (subject: SubjectView) => string | undefined;
  onOpenEntry?: ChangeOpenEntry | undefined;
}

/** Activity: one unified audit log sheet with header review action, compact filter toolbar,
 * clickable actor quick-filters, and day-grouped rows. */
export function ChangesWorkspace(props: ChangesWorkspaceProps) {
  const verdict = () => {
    if (props.busy || !props.list) return NOT_NOW;
    return markVerdict(props.list, props.state);
  };
  const showLookButton = () =>
    verdict().ok && (props.look.kind === "idle" || props.look.kind === "saving");
  const who = (maker: MakerView, caller?: MakerView) =>
    isCaller(maker, caller) ? words.youLower : makerName(maker);
  const headerDescription = () => {
    const review = props.list?.lastReview;
    if (review) {
      return words.lastLook(
        formatInstant(review.at, { timeZone: props.timeZone }),
        who(review.by, props.list?.caller),
      );
    }
    return words.description;
  };

  return (
    <div class="rt-changes" aria-busy={props.busy ? true : undefined}>
      <PageHeader
        title={words.title}
        titleId="changes-title"
        {...(props.titleRef === undefined ? {} : { titleRef: props.titleRef })}
        description={headerDescription()}
        actions={
          <Show when={props.list && showLookButton()}>
            <Button
              type="button"
              label={words.lookButton}
              pendingLabel={words.lookSaving}
              size="sm"
              pending={props.look.kind === "saving"}
              onClick={() => props.onLook()}
            />
          </Show>
        }
      />

      <Show when={props.load === "failed"}>
        <Notice title={words.failedTitle} tone="problem" role="alert">
          <Show when={props.failure}>
            <p>{props.failure}</p>
          </Show>
          <p>{words.failedBody}</p>
          <Button
            type="button"
            label={words.retry}
            variant="secondary"
            size="sm"
            onClick={() => props.onRetry()}
          />
        </Notice>
      </Show>

      <Switch>
        <Match when={props.list}>{(list) => <Loaded {...props} list={list()} />}</Match>
        <Match when={props.load === "loading"}>
          <div class="rt-changes-sheet">
            <ChangesFilters
              state={props.state}
              actors={[]}
              caller={undefined}
              onChange={props.onChange}
            />
            <div class="rt-changes-skeleton">
              <PageSkeleton shape="table" label={words.loading} />
            </div>
          </div>
        </Match>
      </Switch>
    </div>
  );
}

function Loaded(props: ChangesWorkspaceProps & { list: ChangeListView }) {
  const unread = () => unreadSources(props.list).filter((source) => source.name !== "review");
  const groups = () => groupByDay(props.list.changes, props.today, props.timeZone);
  const pastTheEnd = () => props.list.changes.length === 0 && props.list.count > 0;
  const empty = () => props.list.count === 0;
  const verdict = () => (props.busy ? NOT_NOW : markVerdict(props.list, props.state));
  const showInlineClear = () => {
    if (!filtersActive(props.state)) return false;
    const v = verdict();
    return v.ok || v.reason !== "filtered";
  };

  return (
    <div class="rt-changes-body" data-stale={props.load === "failed" ? "" : undefined}>
      <Show when={unread().length > 0}>
        <UnreadNotice sources={unread()} />
      </Show>

      <div class="rt-changes-sheet">
        <ChangesFilters
          state={props.state}
          actors={props.list.actors}
          caller={props.list.caller}
          onChange={props.onChange}
        />

        <ChangesSummary
          list={props.list}
          timeZone={props.timeZone}
          since={props.state.since}
          selectedWho={props.state.who}
          filtered={showInlineClear()}
          onSelectWho={(who) => props.onChange({ who })}
          onClear={props.onClear}
          footer={
            <ReviewBar
              embedded
              verdict={empty() ? NOT_NOW : verdict()}
              look={props.look}
              lastReview={props.list.lastReview}
              asOf={props.list.asOf}
              caller={props.list.caller}
              timeZone={props.timeZone}
              onLook={props.onLook}
              onReload={props.onReload}
              onClear={props.onClear}
              onFromLastLook={() => props.onChange({ since: "look" })}
            />
          }
        />

        <Show when={empty()}>
          <div class="rt-changes-empty">
            <Empty {...props} />
          </div>
        </Show>

        <Show when={pastTheEnd()}>
          <div class="rt-changes-empty">
            <EmptyState
              title={words.pastEnd.title}
              live
              action={
                <Button
                  type="button"
                  label={words.pastEnd.action}
                  variant="secondary"
                  onClick={() => props.onChange({ page: 1 })}
                />
              }
            >
              {words.pastEnd.body}
            </EmptyState>
          </div>
        </Show>

        <Show when={props.list.changes.length > 0}>
          <ChangeOpenEntryContext.Provider value={props.onOpenEntry}>
            <ChangeList
              groups={groups()}
              caller={props.list.caller}
              timeZone={props.timeZone}
              hrefFor={props.hrefFor}
            />
          </ChangeOpenEntryContext.Provider>
        </Show>

        <Show when={props.list.count > props.list.pageSize}>
          <div class="rt-changes-pages">
            <Pager
              count={props.list.count}
              page={props.list.page}
              pageSize={props.list.pageSize}
              onPageChange={(page) => props.onChange({ page })}
            />
          </div>
        </Show>
      </div>

      <ChangesNotes list={props.list} timeZone={props.timeZone} />
    </div>
  );
}

function Empty(props: ChangesWorkspaceProps & { list: ChangeListView }) {
  const kind = () => emptyKind(props.list, props.state);
  return (
    <Switch>
      <Match when={kind() === "filtered"}>
        <EmptyState
          mark="filter-empty"
          title={words.emptyFiltered.title}
          live
          action={
            filtersActive(props.state) ? (
              <Button
                type="button"
                label={words.clear}
                variant="secondary"
                onClick={() => props.onClear()}
              />
            ) : undefined
          }
        >
          {words.emptyFiltered.body}
        </EmptyState>
      </Match>
      <Match when={kind() === "after-look"}>
        <EmptyState
          mark="reviewed"
          tone="accomplished"
          title={words.emptyAfterLook.title}
          live
          action={
            <Button
              type="button"
              label={words.emptyAfterLook.action}
              variant="secondary"
              onClick={() => props.onChange({ since: "all" })}
            />
          }
        >
          {words.emptyAfterLook.body}
        </EmptyState>
      </Match>
      <Match when={kind() === "window"}>
        <EmptyState
          mark="filter-empty"
          title={words.emptyWindow.title}
          live
          action={
            <Button
              type="button"
              label={words.emptyWindow.action}
              variant="secondary"
              onClick={() => props.onChange({ since: "all" })}
            />
          }
        >
          {words.emptyWindow.body}
        </EmptyState>
      </Match>
      <Match when={kind() === "book"}>
        <EmptyState mark="ledger-start" title={words.emptyBook.title} live>
          {words.emptyBook.body}
        </EmptyState>
      </Match>
    </Switch>
  );
}
