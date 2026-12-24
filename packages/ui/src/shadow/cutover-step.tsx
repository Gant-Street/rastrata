import { createUniqueId, For, Show } from "solid-js";
import { CheckField } from "../accounting-controls";
import { DateField } from "../date-field";
import { accountLabel } from "./labels";
import { SourceEffects } from "./source-effects";
import type { SourceView, StatementAccountView } from "./types";
import { words } from "./words";

/** The sources of an account's statements: the ones that feed it. */
const sourcesOf = (account: StatementAccountView, sources: readonly SourceView[]): SourceView[] =>
  sources.filter((source) => source.accountId === account.id);

/** A source no account of the books takes yet: its file is left as it is. */
const unlinked = (source: SourceView): boolean =>
  source.action === "unmapped" || source.accountId === null;

/** What the start date does to one source of an account's statements, as one plain sentence. */
function effect(source: SourceView): string {
  switch (source.action) {
    case "set":
      return source.wouldExclude > 0
        ? words.effectSetAside(source.wouldExclude)
        : words.effectNothingEarlier;
    case "create":
      return words.effectNothingYet;
    case "move_later":
      return [
        words.effectMoves(source.after ?? "", source.startOn ?? ""),
        source.wouldExclude > 0 ? words.effectSetAside(source.wouldExclude) : "",
      ]
        .filter(Boolean)
        .join(" ");
    case "move_earlier":
      return [
        words.effectMoves(source.after ?? "", source.startOn ?? ""),
        source.wouldRestore > 0 ? words.effectComeBack(source.wouldRestore) : "",
      ]
        .filter(Boolean)
        .join(" ");
    case "unchanged":
      return source.excluded > 0
        ? words.effectAlreadySetAside(source.excluded)
        : words.effectAlready;
    default:
      return source.note ?? "";
  }
}

/** Under a ticked account, what the date does to its statements: one sentence for each source, named only when the
 * account has more than one. An account left unticked keeps its own start and says nothing. */
function effects(account: StatementAccountView, sources: readonly SourceView[]): readonly string[] {
  if (!account.chosen) return [];
  const own = sourcesOf(account, sources).filter((source) => !unlinked(source));
  if (own.length === 0) return [words.effectNothingYet];
  return own.map((source) =>
    own.length > 1 ? `${words.provider(source.provider)}: ${effect(source)}` : effect(source),
  );
}

/** The start date, and the accounts whose statements start on it: the first part of the opening balances' first
 * step. The date is the first day that belongs in these books; the balances are for the end of the day before it,
 * and bank history from before it is set aside, where it can still be seen and brought back.
 *
 * The date is saved with the review of the entry, so there is no button here. The accounts that have statements
 * are ticked already (the book chooses them from what it knows of each), and under each ticked one is what the
 * date does to its statements, in a sentence. Stripe starts on its own first day and is not in the list; a file
 * not linked to an account yet is left as it is, and the step says so in one line.
 *
 * Once the opening entry is posted the date cannot move, so it is read, not edited: the day the books start and
 * where each statement starts, with how many earlier transactions were set aside. Controlled: the parent owns the
 * date and the choices and passes back what the service says. */
export function CutoverStep(props: {
  date: string;
  dateError?: string | undefined;
  /** The books' first day: the calendar offers no earlier date. */
  firstDay?: string | undefined;
  accounts: readonly StatementAccountView[];
  sources: readonly SourceView[];
  previewing?: boolean | undefined;
  recorded: { date: string; recordedAt: string; by: string } | null;
  /** The opening entry is posted, so the date cannot move. */
  locked: boolean;
  /** Another write is waiting to be resumed, so nothing here can change. */
  held?: boolean | undefined;
  /** Why the date could not be saved, when no field can say it. The opening balances step shows it by its button. */
  error?: string | undefined;
  notes?: readonly string[] | undefined;
  stripeNote?: string | undefined;
  onDate: (value: string) => void;
  onToggle: (accountId: string, chosen: boolean) => void;
}) {
  const uid = createUniqueId();
  const choices = () => props.accounts.filter((account) => account.selectable);
  const unlinkedCount = () => props.sources.filter(unlinked).length;
  /** The sources in the order of their accounts, so an account's two sources sit together. */
  const byAccount = () => {
    const rank = (source: SourceView) => {
      const at = props.accounts.findIndex((account) => sourcesOf(account, [source]).length > 0);
      return at < 0 ? props.accounts.length : at;
    };
    return [...props.sources].sort((left, right) => rank(left) - rank(right));
  };
  return (
    <Show
      when={!props.locked}
      fallback={
        <div class="rt-shadow-start">
          <Show when={props.recorded}>
            {(recorded) => <p class="rt-shadow-recorded">{words.startsOn(recorded().date)}</p>}
          </Show>
          <SourceEffects
            sources={byAccount()}
            busy={props.previewing === true}
            labelOf={(source) => {
              const account = props.accounts.find((each) => sourcesOf(each, [source]).length > 0);
              return account ? accountLabel(account) : null;
            }}
            current
          />
        </div>
      }
    >
      <div class="rt-shadow-start">
        <DateField
          id={`${uid}-date`}
          label={words.dateLabel}
          required
          value={props.date}
          min={props.firstDay}
          disabled={props.held === true}
          onChange={(value) => props.onDate(value)}
          {...(props.dateError ? { error: props.dateError } : {})}
        />
        <Show when={choices().length > 0}>
          <fieldset class="rt-shadow-fieldset">
            <legend>{words.statementsLegend}</legend>
            <ul class="rt-shadow-checks">
              <For each={choices()}>
                {(account) => (
                  <li>
                    <CheckField
                      label={<bdi>{accountLabel(account)}</bdi>}
                      hint={
                        effects(account, props.sources).length > 0 ? (
                          <For each={effects(account, props.sources)}>
                            {(line) => <span class="rt-shadow-effect">{line}</span>}
                          </For>
                        ) : undefined
                      }
                      checked={account.chosen}
                      disabled={props.held === true}
                      onChange={(checked) => props.onToggle(account.id, checked)}
                    />
                  </li>
                )}
              </For>
            </ul>
            <Show when={props.previewing}>
              <p role="status" class="rt-hint">
                {words.previewing}
              </p>
            </Show>
            <Show when={props.stripeNote}>
              <p class="rt-hint">
                <bdi>{props.stripeNote}</bdi>
              </p>
            </Show>
            <Show when={unlinkedCount() > 0}>
              <p class="rt-hint">{words.unlinked(unlinkedCount())}</p>
            </Show>
            <Show when={(props.notes ?? []).length > 0}>
              <ul class="rt-shadow-notes-list rt-hint" data-facts>
                <For each={props.notes}>{(note) => <li>{note}</li>}</For>
              </ul>
            </Show>
          </fieldset>
        </Show>
      </div>
    </Show>
  );
}
