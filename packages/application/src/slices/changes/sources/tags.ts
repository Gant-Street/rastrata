/** Account tags: a tag set or cleared on an account after the book was set up, read through
 * `accounts.list` (which accounts there are, and the revision of the tags) and `accounts.tagHistory`
 * (every recorded change to one account's tags). The tags that were given when the book was set up are
 * part of the book being opened, not changes after it.
 *
 * Reading the history takes one call for each account, so what was read is kept for as long as neither
 * the tags nor the chart has changed. */
import { actorOf } from "../../../changes/actors.ts";
import type { Candidate } from "../../../changes/candidate.ts";
import { type ActorRef, UNKNOWN_ACTOR } from "../../../changes/kinds.ts";
import { shortDate } from "../../../changes/ledger.ts";
import { formOfLine, knownTaxLine } from "../../../chart/tax-lines.ts";
import type { AccountList, AccountTagHistory } from "../../../client-contracts.gen.ts";
import { sanitizeText } from "../../../ingest/text.ts";
import { callOperation } from "../call.ts";
import { changesState, type TagRow } from "../store.ts";
import { asInstant, type SourceReader } from "./types.ts";

const WHAT: Readonly<Record<string, string>> = {
  cashFlowClass: "cash flow",
  taxLine: "tax line",
  roleKey: "account role",
  kind: "account type",
};

const KIND_NAMES: Readonly<Record<string, string>> = {
  bank: "Bank",
  card: "Card",
};

const FORM_NAMES: Readonly<Record<string, string>> = {
  scheduleC: "Schedule C",
  form1120S: "Form 1120-S",
  form1065: "Form 1065",
  form1125A: "Form 1125-A",
};

const CASH_FLOW_NAMES: Readonly<Record<string, string>> = {
  cash: "Cash",
  operating: "Operating",
  investing: "Investing",
  financing: "Financing",
  noncash: "Non-cash",
};

const ROLE_NAMES: Readonly<Record<string, string>> = {
  "payouts.in-transit": "Payouts in transit",
  "revenue.sales": "Sales",
  "tax.sales": "Sales tax payable",
  refunds: "Refunds",
  chargebacks: "Chargebacks and disputes",
  "stripe.fees": "Stripe fees",
  "stripe.adjustments": "Other Stripe adjustments",
  "stripe.balance": "Stripe balance",
  "catchall.expense": "Watched uncategorized expense",
  "catchall.income": "Watched uncategorized income",
};

function formatTagValue(tag: string, value: string): string {
  if (tag === "taxLine") {
    const formId = formOfLine(value);
    const found = knownTaxLine(value);
    if (formId && found) {
      const form = FORM_NAMES[formId] ?? formId;
      return `${form} line ${found.number} — ${found.label}`;
    }
    const match = /^([a-zA-Z0-9]+)\.line([0-9a-zA-Z]+)$/.exec(value);
    if (match) {
      const form = FORM_NAMES[match[1] as string] ?? (match[1] as string);
      return `${form} line ${match[2]}`;
    }
    return sanitizeText(value, 60);
  }
  if (tag === "cashFlowClass") return CASH_FLOW_NAMES[value] ?? sanitizeText(value, 60);
  if (tag === "roleKey") return ROLE_NAMES[value] ?? sanitizeText(value, 60);
  if (tag === "kind") return KIND_NAMES[value] ?? sanitizeText(value, 60);
  return sanitizeText(value, 60);
}

export const tagsSource: SourceReader = {
  name: "tags",
  title: "Account tags",
  async read({ context }) {
    const state = changesState(context.service);
    const chart = await callOperation<AccountList>(context, "accounts.list", {});
    const booksStartOn = context.service.setupState()?.booksStartOn ?? null;
    const key = `${chart.tagsRevision ?? ""}:${chart.configurationRevision}`;
    let rows = state.tagCache?.key === key ? state.tagCache.rows : null;
    if (rows === null) {
      const read: TagRow[] = [];
      for (const account of chart.accounts) {
        const history = await callOperation<AccountTagHistory>(context, "accounts.tagHistory", {
          accountId: account.id,
        });
        for (const event of history.events)
          if (event.source === "change")
            read.push({
              accountId: account.id,
              code: account.code,
              name: account.name,
              openedOn: account.openedOn,
              tag: event.tag,
              effectiveOn: event.effectiveOn,
              value: event.value,
              recordedAt: event.recordedAt,
              by: event.by ?? null,
            });
      }
      state.tagCache = { key, rows: read };
      rows = read;
    }
    const found: Candidate[] = [];
    const ordinal = new Map<string, number>();
    for (const row of rows) {
      const at = asInstant(row.recordedAt);
      if (at === null) continue;
      const n = (ordinal.get(row.accountId) ?? 0) + 1;
      ordinal.set(row.accountId, n);
      const actor: ActorRef =
        row.by === null ? UNKNOWN_ACTOR : actorOf(row.by, state.labelFor(row.by));
      const what = WHAT[row.tag] ?? "tag";
      const account = `${sanitizeText(row.code, 20)} ${sanitizeText(row.name, 120)}`;
      // Omit the effective date when the tag covers the whole history of the account or books
      // (e.g., internal calendar start 2000-01-01 or <= booksStartOn).
      const fromStart =
        row.effectiveOn <= row.openedOn ||
        (booksStartOn !== null && row.effectiveOn <= booksStartOn);
      const effective = fromStart ? "" : ` (effective ${shortDate(row.effectiveOn)})`;
      const summary =
        row.value === null
          ? `Cleared ${what} on ${account}${effective}.`
          : `Set ${what} on ${account} to ${formatTagValue(row.tag, row.value)}${effective}.`;
      const id = `tag:${row.accountId}:${n}`;
      const record = {
        id,
        at,
        revision: null,
        kind: "account.tagged" as const,
        summary: sanitizeText(summary, 400),
        subject: { kind: "account" as const, id: row.accountId },
        by: { kind: actor.kind, label: actor.label, ...(actor.id ? { id: actor.id } : {}) },
        how: "",
      };
      found.push({
        at,
        revision: null,
        kind: "account.tagged",
        actor,
        order: id,
        build: () => record,
      });
    }
    return { candidates: found };
  },
};
