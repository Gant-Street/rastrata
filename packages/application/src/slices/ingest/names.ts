/** The names of the accounts an answer mentions. An Inbox line says its accounts by their identifiers: a person
 * or an agent reading "5120" has to have read the chart to know what it is, so the answer carries the names of
 * the ones it uses and no others. */
import type { BookState } from "@rastrata/kernel";
import type {
  InboxAccountName,
  InboxEntry,
  InboxItem,
  InboxPendingItem,
  InboxProposal,
} from "../../client-contracts.gen.ts";

interface Mentions {
  readonly items?: readonly InboxItem[];
  readonly pending?: readonly InboxPendingItem[];
  readonly proposals?: readonly InboxProposal[];
  readonly entry?: InboxEntry | undefined;
}

function mentioned({ items = [], pending = [], proposals = [], entry }: Mentions): Set<string> {
  const ids = new Set<string>();
  const add = (id: string | null | undefined) => {
    if (id) ids.add(id);
  };
  const addAll = (said: {
    readonly legs?: readonly { readonly accountId: string }[];
    readonly entry?: InboxEntry;
  }) => {
    for (const leg of said.legs ?? []) add(leg.accountId);
    for (const id of said.entry?.accountIds ?? []) add(id);
  };
  for (const item of items) {
    add(item.ledgerAccountId);
    if (item.suggestion) addAll(item.suggestion);
    if (item.decision?.legs) addAll({ legs: item.decision.legs });
  }
  for (const charge of pending) add(charge.ledgerAccountId);
  for (const proposal of proposals) addAll(proposal);
  if (entry) addAll({ entry });
  return ids;
}

/** The names, in the order of the chart; nothing when no account is mentioned. */
export function namesOf(state: BookState, mentions: Mentions): { accounts?: InboxAccountName[] } {
  const ids = mentioned(mentions);
  if (ids.size === 0) return {};
  return {
    accounts: state.admissionSnapshot.accounts
      .filter((account) => ids.has(account.id))
      .map((account) => ({ id: account.id, name: `${account.code} ${account.name}` })),
  };
}
