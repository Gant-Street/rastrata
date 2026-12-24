import { Menu } from "@ark-ui/solid/menu";
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  on,
  Show,
  untrack,
  type JSX,
} from "solid-js";
import { AccountPicker } from "../kit/account-picker";
import { Button, buttonAttrs } from "../button";
import { formatTransactionDescription, transactionName } from "../entries/display";
import {
  centsToMoney,
  formatBytes,
  formatDate,
  formatFiguresInText,
  formatMoneyAbsolute,
  isNegativeMoney,
  moneySum,
  transactionsIn,
} from "../format";
import {
  EVIDENCE_ACCEPT,
  TAX_TAG_OPTIONS,
  type EntryAttachmentKind,
  type EntryTaxTag,
  type UploadedEvidenceReceipt,
} from "../accounting/entry-notes";
import {
  formatEvidenceDisplay,
  isOpaqueProviderReference,
  parseConnectorMemo,
  type LoadEvidence,
} from "../accounting/evidence-display";
import { EvidenceViewerDialog, type EvidenceViewerTarget } from "../accounting/evidence-viewer";
import { FieldError } from "../field";
import { FileField } from "../file-field";
import { Ellipsis, FileText, X } from "../icons";
import { Details } from "../kit";
import { UiLink } from "../kit/link";
import { ProblemText } from "../kit/problem-text";
import { Notice } from "../notice";
import { FloatingPortal } from "../portal";
import { PageSkeleton } from "../skeleton";
import { SelectField } from "../select-field";
import { TextArea, TextField } from "../text-field";
import { undoWords } from "../entries/words";
import { categorizable as canChooseCategory, exclusionSaid, nameOfAccount } from "./category";
import { parseAmount, withoutSign } from "./cents";
import {
  FlagList,
  instant,
  payeeIdOf,
  proposerName,
  ReconciledMark,
  ruleIdOf,
  StatusChip,
} from "./parts";
import { postRefusal } from "./failures";
import { checkSplit, SplitEditor, type SplitPart } from "./split-editor";
import { looksLikeStripePayout, type StripeNudge } from "./stripe-payout";
import { likelyFirst, likelyKind } from "./new-account";
import { EntryFacts, MatchedEntry, MatchFinder } from "./match";
import type {
  AcceptMode,
  AccountOption,
  InboxDetailView,
  InboxEntryView,
  InboxLegView,
  InboxMatchQuery,
  InboxProposalView,
} from "./types";
import { words } from "./words";
import { DateValue } from "../date-value";

export interface InboxLinks {
  /** A posted journal entry. */
  entry: (journalId: string) => string;
  /** Another For review transaction (for example the payout that books this one). */
  item: (itemId: string) => string;
  /** The rule behind a suggestion, and the editor that makes a new one from this transaction. */
  rule: (ruleId: string) => string;
  newRule: (itemId: string) => string;
  /** The payee whose category a suggestion is. Without it the suggestion still says where it came from. */
  payee?: (payeeId: string) => string;
  /** The reconciliation record a posted transaction is on. Without it the transaction still says it is
   * reconciled. */
  reconciliation?: (reconciliationId: string) => string;
}

export interface CategorizeChoice {
  readonly accountId?: string;
  readonly splits?: readonly { readonly accountId: string; readonly amount: string }[];
  readonly narration?: string;
  readonly workpaper?: string;
  readonly externalRef?: string;
  readonly taxTag?: EntryTaxTag;
  readonly businessPct?: number;
  readonly attachments?: readonly {
    readonly sha256: string;
    readonly kind: EntryAttachmentKind;
    readonly filename?: string;
    readonly summary?: string;
  }[];
  /** The transaction is already in the books and this really is a second payment. */
  readonly allowDuplicate?: boolean;
}

const LONG = 400;

/** The reasons worth saying: "Booked to 4000 Sales" only repeats what the Category field already shows. */
const reasonsOf = (proposal: InboxProposalView): readonly string[] => {
  const worth = proposal.reasons.filter((reason) => !reason.startsWith("Booked to "));
  return worth.length > 0 ? worth : proposal.reasons;
};

type MenuPartProps = (
  own?: JSX.HTMLAttributes<HTMLAnchorElement>,
) => JSX.HTMLAttributes<HTMLAnchorElement>;

/** Compact header, unlabeled human context, and clickable receipt row(s). */
function Facts(props: {
  detail: InboxDetailView;
  open: boolean;
  onLoadEvidence?: LoadEvidence | undefined;
}) {
  const line = () => props.detail.item.line;
  const [expanded, setExpanded] = createSignal(false);
  const [viewing, setViewing] = createSignal<EvidenceViewerTarget | null>(null);

  const counterparty = () => line().counterparty?.trim() ?? "";
  const description = () => line().description.trim();
  const hasSeparateMerchant = () =>
    counterparty().length > 0 && counterparty().toLowerCase() !== description().toLowerCase();
  const heading = () =>
    hasSeparateMerchant()
      ? formatTransactionDescription(counterparty())
      : transactionName(line().description, line().name);
  const long = () => !hasSeparateMerchant() && line().description.length > LONG;

  const visibleReference = () => {
    const ref = line().reference;
    return ref && !isOpaqueProviderReference(ref, line().providerId) ? ref.trim() : null;
  };
  const memoParts = createMemo(() => {
    const raw = line().memo;
    return raw ? parseConnectorMemo(raw) : null;
  });
  const contextTags = createMemo(() => {
    const tags: string[] = [];
    const holder = memoParts()?.cardholder;
    const cat = memoParts()?.category;
    const ref = visibleReference();
    if (holder) tags.push(holder);
    if (cat) tags.push(cat);
    if (ref) tags.push(ref);
    return tags;
  });
  const attachments = () => line().attachments ?? [];
  const hasAttachmentSummary = () => attachments().some((att) => Boolean(att.summary?.trim()));
  const evidenceContext = () => ({
    merchant: counterparty() || line().description,
    date: line().date,
  });
  const hasContext = () =>
    Boolean(memoParts()?.note) ||
    contextTags().length > 0 ||
    Boolean(memoParts()?.ocr && !hasAttachmentSummary());

  return (
    <div class="rt-inbox-facts">
      <header class="rt-inbox-detail-hero">
        <div class="rt-inbox-detail-identity">
          <h2 class="rt-inbox-detail-merchant">
            <span class="rt-inbox-text" data-clamped={long() && !expanded() ? "" : undefined}>
              <bdi>{heading()}</bdi>
            </span>
            <Show when={long()}>
              <button
                type="button"
                class="rt-inbox-link-button"
                aria-expanded={expanded()}
                onClick={() => setExpanded(!expanded())}
              >
                {expanded() ? words.showLessText : words.showAllText}
              </button>
            </Show>
          </h2>
          <Show when={hasSeparateMerchant() && description().length > 0}>
            <p class="rt-inbox-detail-descriptor">
              <bdi>{description()}</bdi>
            </p>
          </Show>
        </div>
        <p class="rt-inbox-detail-amount">
          <span class="rt-inbox-amount">
            {formatMoneyAbsolute(line().amount)}
            <Show when={line().currency !== "USD"}>
              <span class="rt-inbox-currency"> {line().currency}</span>
            </Show>
          </span>{" "}
          <span class="rt-inbox-detail-direction">
            {isNegativeMoney(line().amount) ? words.moneyOut : words.moneyIn}
          </span>
        </p>
      </header>

      <Show
        when={
          (!props.open && props.detail.item.status !== "posted") ||
          Boolean(props.detail.item.coveredBy) ||
          Boolean(props.detail.item.reconciled)
        }
      >
        <div class="rt-inbox-chips">
          <Show
            when={
              (!props.open && props.detail.item.status !== "posted") ||
              Boolean(props.detail.item.coveredBy)
            }
          >
            <StatusChip
              status={props.detail.item.status}
              covered={Boolean(props.detail.item.coveredBy)}
            />
          </Show>
          <Show when={props.detail.item.reconciled}>
            {(mark) => <ReconciledMark statementDate={mark().statementDate} />}
          </Show>
        </div>
      </Show>

      <Show when={hasContext()}>
        <div class="rt-inbox-context">
          <Show when={memoParts()?.note}>
            {(value) => (
              <p class="rt-inbox-memo">
                <bdi>{value()}</bdi>
              </p>
            )}
          </Show>
          <Show when={contextTags().length > 0}>
            <div class="rt-inbox-context-meta">
              <For each={contextTags()}>
                {(tag) => (
                  <span>
                    <bdi>{tag}</bdi>
                  </span>
                )}
              </For>
            </div>
          </Show>
          <Show when={memoParts()?.ocr && !hasAttachmentSummary() ? memoParts()?.ocr : null}>
            {(value) => (
              <p class="rt-inbox-muted rt-inbox-memo">
                <bdi>{value()}</bdi>
              </p>
            )}
          </Show>
        </div>
      </Show>

      <Show when={attachments().length > 0}>
        <ul
          class="rt-inbox-receipt-list"
          aria-label={attachments().length === 1 ? "Receipt" : "Receipts"}
        >
          <For each={attachments()}>
            {(att) => {
              const display = () => formatEvidenceDisplay(att, evidenceContext());
              return (
                <li>
                  <Show
                    when={props.onLoadEvidence}
                    fallback={
                      <div class="rt-inbox-receipt-row">
                        <span class="rt-inbox-receipt-left">
                          <FileText class="rt-inbox-receipt-icon" aria-hidden="true" />
                          <span class="rt-inbox-receipt-name">
                            <bdi>{display().label}</bdi>
                          </span>
                          <Show when={display().format}>
                            {(fmt) => <span class="rt-evidence-format">{fmt()}</span>}
                          </Show>
                        </span>
                      </div>
                    }
                  >
                    <button
                      type="button"
                      class="rt-inbox-receipt-btn"
                      onClick={() =>
                        setViewing({
                          sha256: att.sha256,
                          title: display().label,
                          format: display().format,
                          downloadName: display().downloadName,
                          summary: att.summary,
                        })
                      }
                    >
                      <span class="rt-inbox-receipt-left">
                        <FileText class="rt-inbox-receipt-icon" aria-hidden="true" />
                        <span class="rt-inbox-receipt-name">
                          <bdi>{display().label}</bdi>
                        </span>
                        <Show when={display().format}>
                          {(fmt) => <span class="rt-evidence-format">{fmt()}</span>}
                        </Show>
                      </span>
                      <span class="rt-inbox-receipt-action">View</span>
                    </button>
                  </Show>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>

      <EvidenceViewerDialog
        target={viewing()}
        onClose={() => setViewing(null)}
        onLoadEvidence={props.onLoadEvidence}
      />
    </div>
  );
}

/** What an entry will record, as an accountant reads it: each account with its amount under Debit or Credit and
 * the other side blank, so the entry can be seen to balance. An entry of more than two lines adds the totals. */
function Record(props: {
  legs: readonly InboxLegView[];
  accounts: readonly AccountOption[];
  heading: string;
}) {
  const headingId = createUniqueId();
  const name = (id: string) => nameOfAccount(props.accounts, id);
  const debits = () => props.legs.filter((leg) => !isNegativeMoney(leg.amount));
  const credits = () => props.legs.filter((leg) => isNegativeMoney(leg.amount));
  const sum = (legs: readonly InboxLegView[]) =>
    formatMoneyAbsolute(moneySum(legs.map((leg) => withoutSign(leg.amount))));
  return (
    <section class="rt-inbox-record" aria-labelledby={headingId}>
      <h3 id={headingId} class="rt-inbox-label">
        {props.heading}
      </h3>
      <table class="rt-inbox-effects">
        <thead>
          <tr>
            <th scope="col">
              <span class="rt-sr-only">{words.account}</span>
            </th>
            <th scope="col" class="amount">
              {words.debit}
            </th>
            <th scope="col" class="amount">
              {words.credit}
            </th>
          </tr>
        </thead>
        <tbody>
          <For each={props.legs}>
            {(leg) => (
              <tr>
                <th scope="row">
                  <bdi>{name(leg.accountId)}</bdi>
                </th>
                <td class="amount">
                  {isNegativeMoney(leg.amount) ? "" : formatMoneyAbsolute(leg.amount)}
                </td>
                <td class="amount">
                  {isNegativeMoney(leg.amount) ? formatMoneyAbsolute(leg.amount) : ""}
                </td>
              </tr>
            )}
          </For>
        </tbody>
        <Show when={props.legs.length > 2}>
          <tfoot>
            <tr>
              <th scope="row">{words.total}</th>
              <td class="amount">{sum(debits())}</td>
              <td class="amount">{sum(credits())}</td>
            </tr>
          </tfoot>
        </Show>
      </table>
    </section>
  );
}

/** One suggestion that is not the first: what it would book to, why, and a way to take it instead. */
function Alternative(props: {
  proposal: InboxProposalView;
  /** Taking this would book a payment a second time, because the transaction already has an entry. */
  again: boolean;
  accounts: readonly AccountOption[];
  ownAccountId: string | null;
  links: InboxLinks;
  busy: boolean;
  onAccept: (proposalId: string, allowDuplicate?: boolean) => void;
}) {
  const proposal = () => props.proposal;
  const rule = () => ruleIdOf(proposal().proposer);
  const payeeHref = () => {
    const id = payeeIdOf(proposal().proposer);
    return id && props.links.payee ? props.links.payee(id) : undefined;
  };
  const names = () =>
    (proposal().legs ?? [])
      .filter((leg) => leg.accountId !== props.ownAccountId)
      .map((leg) => nameOfAccount(props.accounts, leg.accountId));
  return (
    <article class="rt-inbox-proposal" aria-label={proposerName(proposal().proposer)}>
      <p class="rt-inbox-proposal-who">
        <strong>
          <bdi>
            {names().length > 0
              ? names().join(", ")
              : (words.kindLabel[proposal().kind] ?? proposal().kind)}
          </bdi>
        </strong>
        <span class="rt-inbox-muted">{words.kindLabel[proposal().kind] ?? proposal().kind}</span>
      </p>
      <ul class="rt-inbox-reasons">
        <For each={proposal().reasons}>
          {(reason) => (
            <li>
              <bdi>{formatFiguresInText(transactionsIn(reason))}</bdi>
            </li>
          )}
        </For>
      </ul>
      <Show when={proposal().kind === "match" && proposal().matchJournalId}>
        {(id) => (
          <Show
            when={proposal().entry}
            fallback={
              <p>
                <UiLink
                  {...buttonAttrs({ variant: "secondary", size: "sm" })}
                  href={props.links.entry(id())}
                >
                  {words.viewEntry}
                </UiLink>
              </p>
            }
          >
            {(entry) => (
              <UiLink class="rt-inbox-entry" href={props.links.entry(id())}>
                <EntryFacts entry={entry()} accounts={props.accounts} />
              </UiLink>
            )}
          </Show>
        )}
      </Show>
      <Show when={proposal().kind === "transfer"}>
        <p class="rt-inbox-muted">{words.pairedWith}</p>
      </Show>
      <div class="rt-inbox-proposal-actions">
        <Button
          variant="secondary"
          size="sm"
          label={props.again ? words.draftAgain : words.useThis}
          disabled={props.busy}
          onClick={() =>
            props.again ? props.onAccept(proposal().id, true) : props.onAccept(proposal().id)
          }
        />
        <Show when={rule()}>
          {(id) => (
            <UiLink
              {...buttonAttrs({ variant: "quiet", size: "sm" })}
              href={props.links.rule(id())}
            >
              {words.openRule}
            </UiLink>
          )}
        </Show>
        <Show when={payeeHref()}>
          {(href) => (
            <UiLink {...buttonAttrs({ variant: "quiet", size: "sm" })} href={href()}>
              {words.openPayee}
            </UiLink>
          )}
        </Show>
      </div>
    </article>
  );
}

/** Overflow menu (`⋯`) built on Ark UI Menu for secondary actions (rules, manual override). */
function MoreActionsMenu(props: {
  ruleHref?: string | undefined;
  /** The payee whose category the suggestion is. */
  payeeHref?: string | undefined;
  newRuleHref: string;
  onChooseCategory?: (() => void) | undefined;
  onSplit?: (() => void) | undefined;
  /** Look for the entry already in the books by hand. */
  onFindMatch?: (() => void) | undefined;
}) {
  return (
    <Menu.Root
      loopFocus
      lazyMount
      unmountOnExit
      positioning={{ strategy: "fixed", placement: "bottom-end", gutter: 6, flip: true }}
      navigate={(detail) =>
        detail.node.dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true, ...detail.modifiers }),
        )
      }
      onSelect={(detail) => {
        if (detail.value === "choose-category") props.onChooseCategory?.();
        else if (detail.value === "split") props.onSplit?.();
        else if (detail.value === "find-match") props.onFindMatch?.();
      }}
    >
      <Menu.Trigger
        {...buttonAttrs({ variant: "secondary", size: "sm", iconOnly: true })}
        aria-label={words.moreActions}
        data-more-actions=""
      >
        <Ellipsis aria-hidden="true" />
      </Menu.Trigger>
      <FloatingPortal>
        <Menu.Positioner>
          <Menu.Content class="rt-popup">
            <Show when={props.onFindMatch}>
              <Menu.Item class="rt-item" value="find-match">
                {words.findMatch}
              </Menu.Item>
            </Show>
            <Show when={props.onChooseCategory}>
              <Menu.Item class="rt-item" value="choose-category">
                {words.chooseCategory}
              </Menu.Item>
            </Show>
            <Show when={props.onSplit}>
              <Menu.Item class="rt-item" value="split">
                {words.splitBetween}
              </Menu.Item>
            </Show>
            <Show when={props.ruleHref}>
              {(href) => (
                <Menu.Item
                  value="open-rule"
                  asChild={(part) => (
                    <UiLink
                      {...(part as unknown as MenuPartProps)({
                        class: "rt-item rt-inbox-menu-link",
                      })}
                      href={href()}
                    >
                      {words.openRule}
                    </UiLink>
                  )}
                />
              )}
            </Show>
            <Show when={props.payeeHref}>
              {(href) => (
                <Menu.Item
                  value="open-payee"
                  asChild={(part) => (
                    <UiLink
                      {...(part as unknown as MenuPartProps)({
                        class: "rt-item rt-inbox-menu-link",
                      })}
                      href={href()}
                    >
                      {words.openPayee}
                    </UiLink>
                  )}
                />
              )}
            </Show>
            <Menu.Item
              value="create-rule"
              asChild={(part) => (
                <UiLink
                  {...(part as unknown as MenuPartProps)({ class: "rt-item rt-inbox-menu-link" })}
                  href={props.newRuleHref}
                >
                  {words.createRule}
                </UiLink>
              )}
            />
          </Menu.Content>
        </Menu.Positioner>
      </FloatingPortal>
    </Menu.Root>
  );
}

/** The right-hand transaction inspector: compact facts on top, unified category/split action block
 * immediately above the fold, and zero raw API provenance. */
export function InboxDetail(props: {
  state: "none" | "loading" | "error" | "ready";
  detail?: InboxDetailView;
  accounts: readonly AccountOption[];
  accountLabel: (item: InboxDetailView["item"]) => string;
  links: InboxLinks;
  /** Whether accepting records the transaction or saves a draft, so the words say what will happen. */
  mode?: AcceptMode;
  busy?: boolean;
  /** Asks the pane to open the category field and move the keyboard to it (the `c` shortcut). */
  focusCategory?: boolean;
  onCategoryFocused?: () => void;
  /** The category chosen on the transaction's own row ("" when none). */
  category?: string;
  onCategory?: (accountId: string) => void;
  /** Add a category from the field or a part of a split ("New category…"): the host opens its form with
   * what was typed, and calls `chosen` with the new account's id once it is saved. */
  onCreateCategory?: ((typed: string, chosen: (accountId: string) => void) => void) | undefined;
  onAccept: (proposalId?: string, allowDuplicate?: boolean) => void;
  onCategorize: (choice: CategorizeChoice) => void;
  onExclude: () => void;
  onRestore: () => void;
  onPost: () => void;
  /** Take a posted transaction back: reverse its entry and return it to review. */
  onUndo?: () => void;
  onRetry: () => void;
  /** Narrow the list to the transactions this payout books. */
  onShowCovered?: (providerId: string) => void;
  /** Search the entries already in the books that this transaction could be (its account, its amount,
   * not linked to another transaction), closest first. Left out, finding a match by hand is not offered. */
  onFindMatches?: ((query: InboxMatchQuery) => Promise<readonly InboxEntryView[]>) | undefined;
  /** Link this transaction to the entry chosen by hand. Nothing new is booked. */
  onMatch?: ((journalId: string) => void) | undefined;
  /** Open the search for a match at once, as a story or an address that asks for it does. */
  openFinder?: boolean;
  /** Optional evidence uploader (`POST /v1/uploads` with `X-Upload-For: evidence`). */
  onUploadEvidence?: ((file: File) => Promise<UploadedEvidenceReceipt>) | undefined;
  /** Optional authenticated evidence loader (`GET /v1/evidence/:sha256`). */
  onLoadEvidence?: LoadEvidence | undefined;
  /** Close the pane (it is a sheet on a phone, which closes itself). */
  onClose?: () => void;
  /** Kept for caller compatibility; the merchant title serves as the pane heading. */
  showTitle?: boolean;
  /** Connecting Stripe, offered on money in that looks like a Stripe payout. Left out, it is not offered. */
  stripeNudge?: StripeNudge | undefined;
}) {
  let region: HTMLElement | undefined;
  const pickerId = createUniqueId();
  const [mode, setMode] = createSignal<"default" | "category" | "split" | "find">(
    untrack(() => (props.openFinder ? "find" : "default")),
  );
  const [ownAccount, setOwnAccount] = createSignal("");
  const [clearedSuggestion, setClearedSuggestion] = createSignal(false);
  const [narration, setNarration] = createSignal("");
  const [workpaper, setWorkpaper] = createSignal("");
  const [externalRef, setExternalRef] = createSignal("");
  const [taxTag, setTaxTag] = createSignal("");
  const [businessPct, setBusinessPct] = createSignal("");
  const [stagedFiles, setStagedFiles] = createSignal<
    readonly { sha256: string; kind: EntryAttachmentKind; filename: string; size: number }[]
  >([]);
  const [uploadingFile, setUploadingFile] = createSignal(false);
  const [uploadError, setUploadError] = createSignal<string | null>(null);
  const uploadErrorId = createUniqueId();
  const [businessPctError, setBusinessPctError] = createSignal<string | null>(null);
  const [enrichmentOpen, setEnrichmentOpen] = createSignal(false);
  const [parts, setParts] = createSignal<readonly SplitPart[]>([
    { accountId: "", amount: "" },
    { accountId: "", amount: "" },
  ]);

  const item = () => props.detail?.item;
  const open = () => item()?.status === "new" || item()?.status === "proposed";
  const categorizable = () => {
    const current = item();
    return current !== undefined && canChooseCategory(current);
  };
  const top = () => props.detail?.proposals[0];
  const others = () => (props.detail?.proposals ?? []).slice(1);

  const suggestedCategoryId = createMemo(() => {
    const first = top();
    if (first?.kind !== "categorize") return "";
    const own = item()?.ledgerAccountId;
    return first.legs?.find((leg) => leg.accountId !== own)?.accountId ?? "";
  });

  const chosenAccount = () => props.category ?? ownAccount();
  const effectiveAccountId = () => {
    if (chosenAccount() !== "") return chosenAccount();
    if (!clearedSuggestion() && suggestedCategoryId() !== "") return suggestedCategoryId();
    return "";
  };
  const setAccountId = (id: string) => {
    setClearedSuggestion(id === "");
    if (props.onCategory) props.onCategory(id);
    else setOwnAccount(id);
  };

  createEffect(
    on(
      () => props.detail?.item.id,
      () => {
        setOwnAccount("");
        setClearedSuggestion(false);
        setNarration("");
        setWorkpaper("");
        setExternalRef("");
        setTaxTag("");
        setBusinessPct("");
        setBusinessPctError(null);
        setEnrichmentOpen(false);
        setStagedFiles([]);
        setUploadError(null);
        setParts([
          { accountId: "", amount: "" },
          { accountId: "", amount: "" },
        ]);
        setMode(untrack(() => (props.openFinder ? "find" : "default")));
      },
    ),
  );

  const splitting = () => mode() === "split";
  const hasEnrichment = () =>
    narration().trim() !== "" ||
    workpaper().trim() !== "" ||
    externalRef().trim() !== "" ||
    taxTag() !== "" ||
    businessPct().trim() !== "" ||
    stagedFiles().length > 0;

  /** Unified category form is open by default for uncategorized items and category suggestions,
   * and opens on demand when overriding a match/transfer/exclude suggestion. */
  const showCategoryForm = () =>
    open() &&
    !item()?.coveredBy &&
    categorizable() &&
    (!top() ||
      top()?.kind === "categorize" ||
      mode() === "category" ||
      mode() === "split" ||
      (props.category ?? "") !== "");

  /** A match can be looked for by hand: a bank transaction that waits, on an account in the books. */
  const canFind = () =>
    open() && !item()?.coveredBy && categorizable() && props.onFindMatches !== undefined;
  const finding = () => mode() === "find" && canFind();
  const findMatch = () => (canFind() ? () => setMode("find") : undefined);
  /** Leave the search: back to what the pane showed, with the keyboard on its menu. */
  const stopFinding = () => {
    setMode("default");
    setTimeout(() => region?.querySelector<HTMLElement>("[data-more-actions]")?.focus(), 0);
  };

  createEffect(() => {
    if (props.focusCategory !== true || props.state !== "ready" || !categorizable()) return;
    props.onCategoryFocused?.();
    untrack(() => {
      if (!showCategoryForm()) setMode("category");
    });
    setTimeout(
      () =>
        region
          ?.querySelector<HTMLInputElement>(".rt-inbox-categorize input[role='combobox']")
          ?.focus(),
      0,
    );
  });

  const total = () => withoutSign(item()?.line.amount ?? "0.00");
  const split = createMemo(() => checkSplit(total(), parts()));
  const canDraft = () => !props.busy && (splitting() ? split().ok : effectiveAccountId() !== "");

  /** The transaction is already in the books: anything that makes another entry is a second payment. */
  const booked = () =>
    (props.detail?.proposals ?? []).some((proposal) => proposal.kind === "match");
  const again = (proposal: InboxProposalView) =>
    booked() && proposal.kind !== "match" && proposal.kind !== "exclude";
  /** What the button does with a suggestion, in one word. */
  const acceptLabel = (proposal: InboxProposalView): string =>
    again(proposal) ? words.draftAgain : proposal.kind === "exclude" ? words.exclude : words.accept;
  // The likely kind first: a purchase sees its expenses before savings and sales.
  const accountsForCategory = createMemo(() =>
    likelyFirst(
      props.accounts.filter((account) => account.value !== item()?.ledgerAccountId),
      likelyKind(item()?.line.amount ?? "0.00"),
    ),
  );

  const usingSuggestion = () => {
    const first = top();
    if (first?.kind !== "categorize") return false;
    if (splitting() || hasEnrichment()) return false;
    const eff = effectiveAccountId();
    return eff !== "" && eff === suggestedCategoryId();
  };

  const draft = () => {
    const note = narration().trim();
    const wp = workpaper().trim();
    const ref = externalRef().trim();
    const tag = taxTag();
    const rawPct = businessPct().trim();
    let parsedPct: number | undefined;
    if (rawPct !== "") {
      const n = Number(rawPct);
      if (/^\d{1,3}$/.test(rawPct) && n >= 0 && n <= 100) {
        parsedPct = n;
        setBusinessPctError(null);
      } else {
        setBusinessPctError("Business use must be a whole number from 0 to 100.");
        setEnrichmentOpen(true);
        return;
      }
    } else {
      setBusinessPctError(null);
    }
    const files = stagedFiles();
    const enrichment = {
      ...(wp ? { workpaper: wp } : {}),
      ...(ref ? { externalRef: ref } : {}),
      ...(tag ? { taxTag: tag as EntryTaxTag } : {}),
      ...(parsedPct !== undefined ? { businessPct: parsedPct } : {}),
      ...(files.length > 0
        ? {
            attachments: files.map((file) => ({
              sha256: file.sha256,
              kind: file.kind,
              filename: file.filename,
            })),
          }
        : {}),
    };
    const duplicate = booked() ? { allowDuplicate: true } : {};
    props.onCategorize(
      splitting()
        ? {
            splits: parts().map((part) => ({
              accountId: part.accountId,
              amount: centsToMoney(parseAmount(part.amount) ?? 0n),
            })),
            ...(note ? { narration: note } : {}),
            ...enrichment,
            ...duplicate,
          }
        : {
            accountId: effectiveAccountId(),
            ...(note ? { narration: note } : {}),
            ...enrichment,
            ...duplicate,
          },
    );
  };

  const handleUploadEvidence = async (files: File[]) => {
    if (!props.onUploadEvidence || files.length === 0) return;
    setUploadError(null);
    setUploadingFile(true);
    try {
      for (const file of files) {
        const receipt = await props.onUploadEvidence(file);
        if (stagedFiles().some((f) => f.sha256 === receipt.sha256)) continue;
        setStagedFiles((prev) => [
          ...prev,
          {
            sha256: receipt.sha256,
            kind: "receipt",
            filename: receipt.name ?? file.name,
            size: receipt.size,
          },
        ]);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Could not upload the file.");
    } finally {
      setUploadingFile(false);
    }
  };

  const topRuleHref = () => {
    const first = top();
    const id = first ? ruleIdOf(first.proposer) : null;
    return id ? props.links.rule(id) : undefined;
  };
  const topPayeeHref = () => {
    const first = top();
    const id = first ? payeeIdOf(first.proposer) : null;
    return id && props.links.payee ? props.links.payee(id) : undefined;
  };
  const topReason = () => {
    const first = top();
    if (!first || !usingSuggestion()) return null;
    return reasonsOf(first)[0] ?? null;
  };

  return (
    <aside
      class="rt-inbox-detail"
      aria-label={words.detailTitle}
      ref={(element) => {
        region = element;
      }}
    >
      <Show when={props.state === "none"}>
        <p class="rt-inbox-muted">{words.detailNone}</p>
      </Show>
      <Show when={props.state === "loading"}>
        <PageSkeleton shape="form" label={words.detailLoading} />
      </Show>
      <Show when={props.state === "error"}>
        <div role="alert">
          <p>{words.detailFailed}</p>
          <Button variant="secondary" size="sm" label={words.retry} onClick={props.onRetry} />
        </div>
      </Show>
      <Show when={props.state === "ready" && props.detail}>
        {(detail) => (
          <>
            <div class="rt-inbox-detail-top">
              <div class="rt-inbox-detail-meta">
                <span class="rt-inbox-date">
                  <DateValue value={detail().item.line.date} />
                </span>
                <span>
                  <bdi>{props.accountLabel(detail().item)}</bdi>
                </span>
              </div>
              <Show when={props.onClose}>
                <Button
                  variant="quiet"
                  size="sm"
                  iconOnly
                  label={words.closeDetail}
                  icon={<X aria-hidden="true" />}
                  onClick={() => props.onClose?.()}
                />
              </Show>
            </div>

            <Facts detail={detail()} open={open()} onLoadEvidence={props.onLoadEvidence} />
            <FlagList flags={detail().item.flags} currency={detail().item.line.currency} />

            <Show when={detail().item.coveredBy}>
              {(cover) => (
                <Notice title={words.coveredNote()}>
                  <Show when={cover().itemId} fallback={<p>{words.coveredAwaiting()}</p>}>
                    {(id) => <UiLink href={props.links.item(id())}>{words.viewPayout}</UiLink>}
                  </Show>
                </Notice>
              )}
            </Show>
            <Show
              when={
                open() && !detail().item.coveredBy && looksLikeStripePayout(detail().item.line)
                  ? props.stripeNudge
                  : undefined
              }
            >
              {(nudge) => (
                <Notice title={words.stripeNudgeTitle}>
                  <p>{words.stripeNudgeBody}</p>
                  <div class="rt-inbox-note-actions">
                    <UiLink
                      {...buttonAttrs({ variant: "secondary", size: "sm" })}
                      href={nudge().href}
                    >
                      {words.connectStripe}
                    </UiLink>
                    <Button
                      variant="quiet"
                      size="sm"
                      label={words.notNow}
                      onClick={() => nudge().onNotNow()}
                    />
                  </div>
                </Notice>
              )}
            </Show>
            <Show when={(detail().coveredCount ?? 0) > 0}>
              <p class="rt-inbox-muted">{words.coversNote(detail().coveredCount ?? 0)}</p>
              <Show when={props.onShowCovered && detail().item.line.providerId}>
                <Button
                  variant="secondary"
                  size="sm"
                  label={words.showCovered}
                  onClick={() => props.onShowCovered?.(detail().item.line.providerId ?? "")}
                />
              </Show>
            </Show>

            <Show when={detail().item.postError}>
              {(message) => (
                <Notice title={words.postFailed} tone="problem" role="alert">
                  <ProblemText problem={postRefusal(message(), detail().item.line.date)} />
                </Notice>
              )}
            </Show>

            <Show when={finding()}>
              <MatchFinder
                date={detail().item.line.date}
                amount={detail().item.line.amount}
                accountName={props.accountLabel(detail().item)}
                accounts={props.accounts}
                search={(query) => props.onFindMatches?.(query) ?? Promise.resolve([])}
                busy={props.busy ?? false}
                onMatch={(journalId) => props.onMatch?.(journalId)}
                onCancel={stopFinding}
              />
            </Show>
            {/* What is decided and the bar that does it are one part of the pane (it lays out as if it were
                not there, so the bar can sit along the pane's bottom): the place a transaction is categorized
                from while it waits. */}
            <div
              class="rt-inbox-detail-rest"
              id={
                open() && !detail().item.coveredBy && !finding() ? "rt-inbox-categorize" : undefined
              }
            >
              <Show when={open() && !detail().item.coveredBy && !finding()}>
                <section
                  class="rt-inbox-decision rt-inbox-categorize"
                  aria-label={words.categorizeTitle}
                >
                  <Show
                    when={showCategoryForm()}
                    fallback={
                      <>
                        <Show when={top()}>
                          {(first) => (
                            <>
                              <Show when={first().kind === "match" && first().matchJournalId}>
                                {(id) => (
                                  <Show
                                    when={first().entry}
                                    fallback={
                                      <>
                                        <p class="rt-inbox-muted">{words.matchHeading}</p>
                                        <p class="rt-inbox-inline-action">
                                          <UiLink
                                            {...buttonAttrs({ variant: "secondary", size: "sm" })}
                                            href={props.links.entry(id())}
                                          >
                                            {words.viewEntry}
                                          </UiLink>
                                        </p>
                                      </>
                                    }
                                  >
                                    {(entry) => (
                                      <MatchedEntry
                                        heading={words.matchHeading}
                                        entry={entry()}
                                        accounts={props.accounts}
                                        href={props.links.entry(id())}
                                      />
                                    )}
                                  </Show>
                                )}
                              </Show>
                              <Show when={first().kind === "transfer"}>
                                <p class="rt-inbox-muted">{words.pairedWith}</p>
                              </Show>
                              <Show when={first().kind === "exclude"}>
                                <p class="rt-inbox-muted">{words.willExclude}</p>
                              </Show>
                              <Show
                                when={
                                  first().kind !== "match" &&
                                  first().kind !== "exclude" &&
                                  (first().legs?.length ?? 0) > 0
                                }
                              >
                                <Record
                                  legs={first().legs ?? []}
                                  accounts={props.accounts}
                                  heading={words.willRecord}
                                />
                              </Show>
                              {/* A payout says what it books in the line above (the transactions it
                                includes), so the service's longer account of it is not repeated here. */}
                              <Show
                                when={
                                  reasonsOf(first()).length > 0 &&
                                  !(first().kind === "event" && (detail().coveredCount ?? 0) > 0)
                                }
                              >
                                <p class="rt-inbox-reason">
                                  <bdi>
                                    {formatFiguresInText(
                                      transactionsIn(reasonsOf(first())[0] ?? ""),
                                    )}
                                  </bdi>
                                </p>
                              </Show>
                            </>
                          )}
                        </Show>
                        <Show when={!top() && !categorizable()}>
                          <p class="rt-inbox-muted">{words.noSuggestions}</p>
                        </Show>
                      </>
                    }
                  >
                    <Show when={booked() || props.mode === "draft"}>
                      <p class="rt-hint">
                        {booked() ? words.draftAgainHint : words.recordDraftHint}
                      </p>
                    </Show>
                    <div class="rt-inbox-field-head">
                      <span
                        class="rt-inbox-field-label"
                        aria-hidden="true"
                        onClick={() => {
                          if (!splitting()) document.getElementById(pickerId)?.focus();
                        }}
                      >
                        {splitting() ? words.splitTitle : words.chooseAccount}
                      </span>
                      <Button
                        variant="quiet"
                        size="sm"
                        label={splitting() ? words.singleCategory : words.splitBetween}
                        aria-expanded={splitting()}
                        disabled={props.busy ?? false}
                        onClick={() => setMode(splitting() ? "category" : "split")}
                      />
                    </div>
                    <Show
                      when={splitting()}
                      fallback={
                        <AccountPicker
                          id={pickerId}
                          compact
                          hideLabel
                          label={words.chooseAccount}
                          accounts={accountsForCategory()}
                          // Money coming in may be a Stripe payout reaching the bank, booked against Stripe's
                          // payouts on the way; money going out never is.
                          allowClearing={likelyKind(item()?.line.amount ?? "0.00") === "income"}
                          value={effectiveAccountId()}
                          onChange={setAccountId}
                          createLabel={words.newCategory}
                          noMatchLabel={words.noCategoryCalled}
                          onCreate={
                            props.onCreateCategory
                              ? (typed) => props.onCreateCategory?.(typed, setAccountId)
                              : undefined
                          }
                        />
                      }
                    >
                      <SplitEditor
                        total={total()}
                        accounts={accountsForCategory()}
                        parts={parts()}
                        onChange={setParts}
                        onCreate={props.onCreateCategory}
                        hideLegend
                      />
                    </Show>
                    <Show when={topReason()}>
                      {(reason) => (
                        <p class="rt-inbox-reason">
                          <bdi>{formatFiguresInText(transactionsIn(reason()))}</bdi>
                        </p>
                      )}
                    </Show>
                    <div class="rt-inbox-enrichment">
                      <Details
                        summary={words.noteOrReceipt}
                        plain
                        open={enrichmentOpen()}
                        onOpenChange={setEnrichmentOpen}
                      >
                        <div class="rt-inbox-enrichment-fields">
                          <TextArea
                            label={words.narration}
                            rows={2}
                            value={narration()}
                            onInput={(event) => setNarration(event.currentTarget.value)}
                          />
                          <TextArea
                            label="Supporting note"
                            rows={2}
                            value={workpaper()}
                            placeholder="Calculation, business purpose, or split rationale"
                            onInput={(event) => setWorkpaper(event.currentTarget.value)}
                          />
                          <TextField
                            label="Reference"
                            value={externalRef()}
                            placeholder="Invoice, order, or check number"
                            onInput={(event) => setExternalRef(event.currentTarget.value)}
                          />
                          <SelectField
                            label="Tax tag"
                            items={TAX_TAG_OPTIONS}
                            value={taxTag()}
                            onChange={setTaxTag}
                          />
                          <TextField
                            label="Business use (%)"
                            inputMode="numeric"
                            value={businessPct()}
                            placeholder="100"
                            error={businessPctError() ?? undefined}
                            onInput={(event) => {
                              setBusinessPct(event.currentTarget.value);
                              if (businessPctError()) setBusinessPctError(null);
                            }}
                          />
                          <Show when={props.onUploadEvidence}>
                            <FileField
                              multiple
                              label="Attach receipt or invoice"
                              button={uploadingFile() ? "Uploading…" : "Attach receipt"}
                              accept={EVIDENCE_ACCEPT}
                              disabled={props.busy === true || uploadingFile()}
                              onFile={(file) => void handleUploadEvidence([file])}
                              onFiles={(files) => void handleUploadEvidence(files)}
                            />
                          </Show>
                          <Show when={stagedFiles().length > 0}>
                            <ul class="rt-inbox-staged-files" aria-label="Attached files">
                              <For each={stagedFiles()}>
                                {(file) => (
                                  <li>
                                    <span>
                                      <bdi>{file.filename}</bdi> ({formatBytes(file.size)})
                                    </span>
                                    <Button
                                      variant="quiet"
                                      size="sm"
                                      label="Remove"
                                      onClick={() =>
                                        setStagedFiles((prev) =>
                                          prev.filter((row) => row.sha256 !== file.sha256),
                                        )
                                      }
                                    />
                                  </li>
                                )}
                              </For>
                            </ul>
                          </Show>
                          <Show when={uploadError()}>
                            {(msg) => <FieldError id={uploadErrorId}>{msg()}</FieldError>}
                          </Show>
                        </div>
                      </Details>
                    </div>
                  </Show>
                </section>

                <Show when={others().length > 0}>
                  <section class="rt-inbox-section" aria-labelledby="rt-inbox-others">
                    <h3 id="rt-inbox-others">{words.otherSuggestions}</h3>
                    <Show when={top()?.kind === "match"}>
                      <p class="rt-hint">{words.alreadyBooked}</p>
                    </Show>
                    <For each={others()}>
                      {(proposal) => (
                        <Alternative
                          proposal={proposal}
                          again={again(proposal)}
                          accounts={props.accounts}
                          ownAccountId={detail().item.ledgerAccountId}
                          links={props.links}
                          busy={props.busy ?? false}
                          onAccept={props.onAccept}
                        />
                      )}
                    </For>
                  </section>
                </Show>
              </Show>

              <Show when={detail().item.status === "drafted" && !detail().item.coveredBy}>
                <section class="rt-inbox-decision">
                  <p class="rt-inbox-muted">{words.draftWaiting}</p>
                  <Show when={detail().item.decision?.legs}>
                    {(legs) => (
                      <Record legs={legs()} accounts={props.accounts} heading={words.willRecord} />
                    )}
                  </Show>
                </section>
              </Show>

              <Show when={detail().item.status === "posted"}>
                <section class="rt-inbox-decision">
                  <Show
                    when={
                      detail().item.decision?.kind === "match" ? detail().matchedEntry : undefined
                    }
                    fallback={
                      <p class="rt-inbox-muted">
                        {detail().item.decision?.kind === "match"
                          ? words.matchedAs
                          : words.postedAs}
                      </p>
                    }
                  >
                    {(entry) => (
                      <MatchedEntry
                        heading={words.matchedHeading}
                        entry={entry()}
                        accounts={props.accounts}
                        href={props.links.entry(entry().journalId)}
                      />
                    )}
                  </Show>
                  <Show when={detail().item.reconciled}>
                    {(mark) => (
                      <p class="rt-inbox-muted">
                        {words.reconciledNote(formatDate(mark().statementDate))}
                        <Show when={props.links.reconciliation}>
                          {(link) => (
                            <>
                              {" "}
                              <UiLink href={link()(mark().reconciliationId)}>
                                {words.viewReconciliation}
                              </UiLink>
                            </>
                          )}
                        </Show>
                      </p>
                    )}
                  </Show>
                </section>
              </Show>

              <Show when={detail().item.status === "excluded" && !detail().item.coveredBy}>
                <section class="rt-inbox-decision">
                  <Show
                    when={exclusionSaid(detail().item.exclusion).note}
                    fallback={
                      <p>
                        <strong>
                          {words.exclusionLabel[detail().item.exclusion?.code ?? "manual"] ??
                            words.statusLabel.excluded}
                        </strong>
                        {/* A reason that only says what the label says (the one kept when none was given)
                          is not said twice. */}
                        <Show
                          when={
                            detail().item.exclusion?.reason.trim() !== words.excludedDefault
                              ? detail().item.exclusion?.reason
                              : undefined
                          }
                        >
                          {(reason) => (
                            <>
                              {": "}
                              <bdi>{reason()}</bdi>
                            </>
                          )}
                        </Show>
                      </p>
                    }
                  >
                    {(note) => <p>{note()}</p>}
                  </Show>
                </section>
              </Show>

              <Show when={detail().history.length > 0}>
                <Details summary={words.history} plain>
                  <ol class="rt-inbox-history">
                    <For each={detail().history}>
                      {(entry) => (
                        <li>
                          <span>
                            {words.historyKind[entry.kind] ?? entry.kind} {words.by(entry.by)}
                          </span>
                          <span class="rt-inbox-muted">
                            {instant(entry.at)}
                            <Show when={entry.reason}>
                              {" — "}
                              <bdi>{entry.reason}</bdi>
                            </Show>
                          </span>
                        </li>
                      )}
                    </For>
                  </ol>
                </Details>
              </Show>

              {/* What can be done to the transaction, in one bar along the bottom of the pane: labeled buttons,
                the main one last, and the rest in the menu at the end. It stays in view while the pane
                scrolls. */}
              <Show when={open() && !detail().item.coveredBy && !finding()}>
                <div class="rt-inbox-detail-bar" role="toolbar" aria-label={words.detailBar}>
                  <div class="rt-inbox-detail-actions-main">
                    {/* Where setting it aside is what is suggested, the other choice is to book it. */}
                    <Show
                      when={!showCategoryForm() && top()?.kind === "exclude"}
                      fallback={
                        <Button
                          label={words.exclude}
                          variant="secondary"
                          size="sm"
                          disabled={props.busy ?? false}
                          onClick={props.onExclude}
                        />
                      }
                    >
                      <Show when={categorizable()}>
                        <Button
                          label={words.categorizeInstead}
                          variant="secondary"
                          size="sm"
                          disabled={props.busy ?? false}
                          onClick={() => setMode("category")}
                        />
                      </Show>
                    </Show>
                    <Show
                      when={showCategoryForm()}
                      fallback={
                        <Show when={top()}>
                          {(first) => (
                            <Button
                              label={acceptLabel(first())}
                              variant="primary"
                              size="sm"
                              pending={props.busy ?? false}
                              disabled={props.busy ?? false}
                              onClick={() =>
                                again(first())
                                  ? props.onAccept(first().id, true)
                                  : props.onAccept(first().id)
                              }
                            />
                          )}
                        </Show>
                      }
                    >
                      <Show when={!top() ? findMatch() : undefined}>
                        {(find) => (
                          <Button
                            label={words.findMatch}
                            variant="secondary"
                            size="sm"
                            disabled={props.busy ?? false}
                            onClick={() => find()()}
                          />
                        )}
                      </Show>
                      <Show
                        when={usingSuggestion() && top()}
                        fallback={
                          <Button
                            label={
                              booked()
                                ? words.draftAgain
                                : props.mode === "draft"
                                  ? words.categorizeConfirmDraft
                                  : words.categorizeConfirm
                            }
                            variant="primary"
                            size="sm"
                            pending={props.busy ?? false}
                            pendingLabel={
                              booked() ? words.draftAgainPending : words.categorizePending
                            }
                            disabled={!canDraft() || uploadingFile()}
                            onClick={draft}
                          />
                        }
                      >
                        {(first) => (
                          <Button
                            label={acceptLabel(first())}
                            variant="primary"
                            size="sm"
                            pending={props.busy ?? false}
                            disabled={props.busy ?? false}
                            onClick={() =>
                              again(first())
                                ? props.onAccept(first().id, true)
                                : props.onAccept(first().id)
                            }
                          />
                        )}
                      </Show>
                    </Show>
                  </div>
                  <Show
                    when={showCategoryForm()}
                    fallback={
                      <MoreActionsMenu
                        ruleHref={topRuleHref()}
                        payeeHref={topPayeeHref()}
                        newRuleHref={props.links.newRule(detail().item.id)}
                        onFindMatch={findMatch()}
                        onChooseCategory={categorizable() ? () => setMode("category") : undefined}
                        onSplit={categorizable() ? () => setMode("split") : undefined}
                      />
                    }
                  >
                    <MoreActionsMenu
                      ruleHref={topRuleHref()}
                      payeeHref={topPayeeHref()}
                      newRuleHref={props.links.newRule(detail().item.id)}
                      onFindMatch={top() ? findMatch() : undefined}
                    />
                  </Show>
                </div>
              </Show>
              <Show when={detail().item.status === "drafted" && !detail().item.coveredBy}>
                <div class="rt-inbox-detail-bar" role="toolbar" aria-label={words.detailBar}>
                  <div class="rt-inbox-detail-actions-main">
                    <Button
                      label={words.restore}
                      variant="secondary"
                      size="sm"
                      disabled={props.busy ?? false}
                      onClick={props.onRestore}
                    />
                    <Button
                      label={words.post}
                      variant="primary"
                      size="sm"
                      pending={props.busy ?? false}
                      disabled={props.busy ?? false}
                      onClick={props.onPost}
                    />
                  </div>
                  <MoreActionsMenu newRuleHref={props.links.newRule(detail().item.id)} />
                </div>
              </Show>
              <Show when={detail().item.status === "posted"}>
                <div class="rt-inbox-detail-bar" role="toolbar" aria-label={words.detailBar}>
                  <div class="rt-inbox-detail-actions-main">
                    <Show
                      when={
                        detail().item.decision?.kind === "match" && detail().matchedEntry
                          ? undefined
                          : detail().item.journalId
                      }
                    >
                      {(id) => (
                        <UiLink
                          {...buttonAttrs({ variant: "secondary", size: "sm" })}
                          href={props.links.entry(id())}
                        >
                          {words.viewEntry}
                        </UiLink>
                      )}
                    </Show>
                    <Show when={props.onUndo && !detail().item.coveredBy}>
                      <Button
                        label={undoWords.action}
                        variant="secondary"
                        size="sm"
                        disabled={props.busy ?? false}
                        onClick={() => props.onUndo?.()}
                      />
                    </Show>
                  </div>
                  <MoreActionsMenu newRuleHref={props.links.newRule(detail().item.id)} />
                </div>
              </Show>
              <Show when={detail().item.status === "excluded" && !detail().item.coveredBy}>
                <div class="rt-inbox-detail-bar" role="toolbar" aria-label={words.detailBar}>
                  <div class="rt-inbox-detail-actions-main">
                    <Button
                      label={words.restore}
                      variant="secondary"
                      size="sm"
                      disabled={props.busy ?? false}
                      onClick={props.onRestore}
                    />
                  </div>
                  <MoreActionsMenu newRuleHref={props.links.newRule(detail().item.id)} />
                </div>
              </Show>
            </div>
          </>
        )}
      </Show>
    </aside>
  );
}
