import type { BankLine, DecidedItem, IngestItem } from "../../ingest-types.ts";
import type { LinesSaid, PostedLine } from "../../rules/history.ts";
import type { ApplicationService } from "../../service.ts";
import { decidedItems, listItems, recentlyPosted } from "../ingest/read.ts";

/** What the rules lane reads from the ingest lane: the open Inbox, to test a rule against, the lines
 * the history was posted from, and the decisions people made there, to learn from. The ingest lane owns its tables; this is the only
 * place the rules lane looks at them, and it goes through the read functions the ingest lane
 * exports (`slices/ingest/read.ts`), never its SQL. */

/** The most Inbox lines one test reads. */
export const INBOX_SCAN_LIMIT = 20000;
const PAGE = 1000;

export interface InboxView {
  /** False when the Inbox could not be read; the caller says so rather than showing zero. */
  readonly available: boolean;
  /** Lines still awaiting review: new or proposed, in the order they arrived. */
  readonly items: readonly IngestItem[];
  /** True when there were more than `INBOX_SCAN_LIMIT`. */
  readonly truncated: boolean;
}

export function readInbox(service: ApplicationService): InboxView {
  const items: IngestItem[] = [];
  let after: string | undefined;
  for (;;) {
    const page = listItems(service, {
      statuses: ["new", "proposed"],
      limit: PAGE,
      ...(after !== undefined ? { after } : {}),
    });
    items.push(...page.items);
    if (page.next === null) return { available: true, items, truncated: false };
    if (items.length >= INBOX_SCAN_LIMIT) return { available: true, items, truncated: true };
    after = page.next;
  }
}

/** Lines a person or a proposer has decided (drafted or posted) with the entry they chose. */
export function readDecisions(service: ApplicationService): readonly DecidedItem[] {
  return decidedItems(service);
}

/** The most Inbox lines read for their words. An older entry is known by its own. */
const MOST_SAID = 5000;

/** The bank line each of these entries was posted from, when it came through the Inbox. An entry that moved money
 * between two accounts has a line on each; the one that counts is on the side the history reads it from. */
export function linesSaid(service: ApplicationService, history: readonly PostedLine[]): LinesSaid {
  const wanted = new Map(history.map((line) => [line.journalId, line]));
  const said = new Map<string, BankLine>();
  if (wanted.size === 0) return said;
  for (const item of recentlyPosted(service, MOST_SAID)) {
    const line = wanted.get(item.journalId);
    if (line?.bankAccountId === item.ledgerAccountId && line.cents > 0n === item.moneyIn)
      said.set(item.journalId, item.line);
  }
  return said;
}
