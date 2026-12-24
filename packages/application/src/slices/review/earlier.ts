/** How the lines that read like this one were booked before: the first thing a person asks about a line nothing
 * is suggested for, and the check on one that a guess is made for.
 *
 * Two lines read the same when they name the same counterparty, or say the same words, once numbers, dates and
 * reference ids are dropped (`rules/classifier.ts` reads a memo the same way), and the money moved the same way.
 * It is a lookup and not a prediction: nothing is said of a line whose words are merely alike.
 *
 * The accounts are those of the entry in the books, which may not be what was first decided. An entry that a
 * correction has touched stands for nobody's decision and is left out. */
import type { BankLine } from "../../ingest-types.ts";
import { matchIndexFor } from "../ingest/match-index.ts";
import { type PostedItem, recentlyPosted } from "../ingest/read.ts";
import { features } from "../../rules/classifier.ts";
import type { ApplicationService } from "../../service.ts";

/** How many of the newest posted lines are looked at: more than two years of a busy small business. */
const LOOKED_AT = 3000;
const MOST = 3;

export interface Earlier {
  readonly accountIds: readonly string[];
  readonly times: number;
  readonly lastOn: string;
}

type Words = Pick<BankLine, "counterparty" | "description">;

/** What a line can be recognised by. None when it has no words left, as "0042 1120" has not. */
function keysOf(line: Words, moneyIn: boolean): string[] {
  const side = moneyIn ? "in" : "out";
  return [line.counterparty ?? "", line.description].flatMap((said) => {
    const words = features(said);
    return words.length > 0 ? [`${side} ${words.join(" ")}`] : [];
  });
}

export type EarlierLookup = (line: Words, moneyIn: boolean) => Earlier[];

export async function earlierLookup(service: ApplicationService): Promise<EarlierLookup> {
  const index = matchIndexFor((await service.readAggregate()).aggregate.state);
  const byKey = new Map<string, PostedItem[]>();
  for (const item of recentlyPosted(service, LOOKED_AT))
    for (const key of new Set(keysOf(item.line, item.moneyIn))) {
      const held = byKey.get(key);
      if (held) held.push(item);
      else byKey.set(key, [item]);
    }
  /** The accounts an entry books besides the line's own, or null when it no longer stands. */
  const othersOf = (item: PostedItem): string[] | null => {
    if (!index.inEffect(item.journalId)) return null;
    const postings = index.journal(item.journalId)?.journal.postings ?? [];
    const others = new Set<string>();
    for (const posting of postings)
      if (posting.accountId !== item.ledgerAccountId) others.add(posting.accountId);
    return others.size > 0 && others.size <= 20 ? [...others].sort() : null;
  };
  return (line, moneyIn) => {
    const same = new Map<string, PostedItem>();
    for (const key of keysOf(line, moneyIn))
      for (const item of byKey.get(key) ?? []) same.set(item.itemId, item);
    const groups = new Map<string, { accountIds: string[]; times: number; lastOn: string }>();
    for (const item of same.values()) {
      const accountIds = othersOf(item);
      if (accountIds === null) continue;
      const key = accountIds.join(" ");
      const group = groups.get(key) ?? { accountIds, times: 0, lastOn: "" };
      group.times += 1;
      if (item.postedOn > group.lastOn) group.lastOn = item.postedOn;
      groups.set(key, group);
    }
    return [...groups.values()]
      .sort((a, b) => b.times - a.times || (a.lastOn < b.lastOn ? 1 : a.lastOn > b.lastOn ? -1 : 0))
      .slice(0, MOST);
  };
}
