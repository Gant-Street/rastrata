/** Payees: when each was made and changed, and by whom, read through `payees.list` with every version of
 * each payee (the list keeps who recorded every version, and when). A version says what it changed against
 * the one before: the category set or cleared, the payee retired or brought back, or the parts edited.
 * The chart is read through `accounts.list` to name a category, so a change reads "6170 Meals" and not an
 * identifier.
 *
 * Versions written by a 1099 vendor's save are here too (a vendor is a payee with 1099 details, and its
 * name and words are the payee's), and so are the payees Rastrata made from the 1099 vendors when the list
 * of payees came in, by Rastrata. */
import { actorOf, authorOf } from "../../../changes/actors.ts";
import type { Candidate } from "../../../changes/candidate.ts";
import { type ActorRef, type ChangeKind, UNKNOWN_ACTOR } from "../../../changes/kinds.ts";
import type {
  AccountList,
  ChangeRecord,
  PayeeList,
  PayeeVersion,
} from "../../../client-contracts.gen.ts";
import { sanitizeText } from "../../../ingest/text.ts";
import { callOperation } from "../call.ts";
import { changesState } from "../store.ts";
import { asInstant, type SourceReader } from "./types.ts";

/** At most this many pages of 200 payees are read. */
const MAX_PAGES = 50;

const quoted = (name: string): string => `"${sanitizeText(name, 80)}"`;

const sameWords = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((word, index) => word === b[index]);

/** What one version says, against the one before it (none for the first). */
export function describePayeeVersion(
  version: PayeeVersion,
  before: PayeeVersion | undefined,
  accountName: (accountId: string) => string,
): { readonly kind: ChangeKind; readonly summary: string } {
  const name = quoted(version.name);
  const category = version.categoryAccountId ?? null;
  // The list gives a payee's newest 200 versions: the oldest of those is not its first if it has more.
  if (before === undefined && version.version > 1)
    return { kind: "payee.changed", summary: `Updated payee ${name}.` };
  if (before === undefined)
    return {
      kind: "payee.created",
      summary:
        category === null
          ? `Created payee ${name}.`
          : `Created payee ${name} with the category ${accountName(category)}.`,
    };
  const parts: string[] = [];
  if (version.name !== before.name) parts.push("name");
  if (!sameWords(version.words, before.words)) parts.push("words");
  const categoryChanged = category !== (before.categoryAccountId ?? null);
  if (categoryChanged) parts.push("category");
  if (version.note !== before.note) parts.push("note");
  if (version.defaultAccountId !== before.defaultAccountId) parts.push("default account");
  const retiredChanged = version.retired !== before.retired;
  if (retiredChanged) parts.push(version.retired ? "retired" : "brought back");
  // One part alone gets its own sentence; a payee whose name changed is named as it was too.
  if (parts.length === 1 && categoryChanged)
    return {
      kind: "payee.changed",
      summary:
        category === null
          ? `Cleared the category of payee ${name}.`
          : `Set the category of payee ${name} to ${accountName(category)}.`,
    };
  if (parts.length === 1 && retiredChanged)
    return {
      kind: "payee.changed",
      summary: version.retired ? `Retired payee ${name}.` : `Brought back payee ${name}.`,
    };
  if (parts.length === 1 && version.name !== before.name)
    return {
      kind: "payee.changed",
      summary: `Renamed payee ${quoted(before.name)} to ${name}.`,
    };
  return {
    kind: "payee.changed",
    summary:
      parts.length === 0
        ? `Updated payee ${name}.`
        : `Updated payee ${name} (${parts.join(", ")}).`,
  };
}

/** What a version made by Rastrata itself says about why. */
const howOf = (version: PayeeVersion): string =>
  version.via === "migration"
    ? "Made from the 1099 vendor of the same name when the list of payees came in."
    : version.via === "taxVendors.save"
      ? "Saved from the list of 1099 vendors."
      : "";

export const payeesSource: SourceReader = {
  name: "payees",
  title: "Payees",
  async read({ context }) {
    const state = changesState(context.service);
    const chart = await callOperation<AccountList>(context, "accounts.list", {});
    const names = new Map(
      chart.accounts.map((account) => [
        account.id,
        `${sanitizeText(account.code, 20)} ${sanitizeText(account.name, 120)}`,
      ]),
    );
    const accountName = (accountId: string): string =>
      names.get(accountId) ?? "an account that is no longer in the chart";
    const found: Candidate[] = [];
    let incomplete: string | undefined;
    for (let page = 1; ; page++) {
      if (page > MAX_PAGES) {
        incomplete = `Only the first ${MAX_PAGES * 200} payees were read.`;
        break;
      }
      const list = await callOperation<PayeeList>(context, "payees.list", {
        includeRetired: true,
        includeHistory: true,
        page,
        pageSize: 200,
      });
      for (const { payeeId, versions } of list.history ?? []) {
        versions.forEach((version, index) => {
          const at = asInstant(version.recordedAt);
          if (at === null) return;
          const change = describePayeeVersion(version, versions[index - 1], accountName);
          // Rastrata's own versions (the move from 1099 vendors) are Rastrata's, by that name.
          const actor: ActorRef =
            version.principal === ""
              ? UNKNOWN_ACTOR
              : version.principal.startsWith("service:")
                ? authorOf({ kind: "service" })
                : actorOf(version.principal, state.labelFor(version.principal));
          const id = `payee:${payeeId}:${version.version}`;
          // Two versions recorded in the same instant are listed newest first, as the list is.
          const order = `payee:${payeeId}:${String(999_999 - version.version).padStart(6, "0")}`;
          const how = howOf(version);
          found.push({
            at,
            revision: null,
            kind: change.kind,
            actor,
            order,
            build: (): ChangeRecord => ({
              id,
              at,
              revision: null,
              kind: change.kind,
              summary: sanitizeText(change.summary, 400),
              subject: { kind: "payee", id: payeeId },
              by: { kind: actor.kind, label: actor.label, ...(actor.id ? { id: actor.id } : {}) },
              how,
            }),
          });
        });
      }
      if (page * 200 >= list.count) break;
    }
    return incomplete === undefined ? { candidates: found } : { candidates: found, incomplete };
  },
};
