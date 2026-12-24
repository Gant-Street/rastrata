/** Who made one entry and what was done to it since, for `journal.get`: read from the records Activity reads, and
 * named as Activity names a maker, so the entry's page and Activity never disagree.
 *
 * - Who posted it, and who reversed it: what `commitAction` kept for the command that posted it, and for the one
 *   that reversed it (`changes_commits`, named by `makerOf`, as the ledger's changes are).
 * - Who created it: the decision in For review that drafted it, when it came from a bank line (`decision` on the
 *   Inbox line, by its `principal`, named as For review's notes in Activity name it).
 * - Notes and files added: the rows `entries.annotate` appends, each with who and when.
 *
 * Nothing is guessed: a maker the book did not record is left out, and an entry whose poster was never recorded
 * has no `postedBy`. Nothing here writes. */
import type { AccessPrincipal } from "../../agent/principal.ts";
import { actorOf } from "../../changes/actors.ts";
import type { ActorRef } from "../../changes/kinds.ts";
import { makerOf } from "../../changes/ledger.ts";
import type { ChangeActor, EntryHistoryEvent } from "../../client-contracts.gen.ts";
import type { ApplicationService } from "../../service.ts";
import { entriesStore } from "../entries/store.ts";
import { callerActor, changesState } from "./store.ts";

/** The most events one entry lists. Far more than an entry gathers; the oldest steps (created, posted) are always
 * kept and the newest of the rest. */
const MAX_EVENTS = 100;

/** The commands that made the entry and that reversed it, as the book's revisions hold them. */
export interface EntryCommands {
  readonly journalId: string;
  /** The identifier of the command that posted the entry. */
  readonly posted: string;
  /** The identifier of the command that reversed it, when a reversal names it as the original. */
  readonly reversed?: string | undefined;
}

export interface EntryMakers {
  readonly postedBy?: ChangeActor;
  readonly postedAt?: string;
  readonly approvedBy?: ChangeActor;
  readonly history: EntryHistoryEvent[];
  readonly caller: ChangeActor;
}

const wire = (actor: ActorRef): ChangeActor => ({
  kind: actor.kind,
  label: actor.label,
  ...(actor.id ? { id: actor.id } : {}),
});

const sameActor = (left: ActorRef, right: ActorRef): boolean =>
  left.kind === right.kind &&
  (left.id !== undefined || right.id !== undefined
    ? left.id === right.id
    : left.label === right.label);

const instant = (value: string): string => {
  const time = Date.parse(value);
  return Number.isNaN(time) ? value : new Date(time).toISOString();
};

interface Decided {
  readonly at: string;
  readonly principal: string;
}

/** The earliest decision in For review that drafted this entry and says who made it: categorizing a line or
 * accepting a suggestion for it. A line matched to an entry booked by hand did not make that entry, and a line a
 * payout covers was not decided on its own, so neither is read. */
function decisionOf(service: ApplicationService, journalId: string): Decided | null {
  // A book that never brought a bank line in has no For review yet; reading an entry does not make one.
  const hasInbox = service.store
    .query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='app_ingest_items'")
    .get();
  if (!hasInbox) return null;
  const rows = service.store
    .query("SELECT decision FROM app_ingest_items WHERE journal_id=? AND decision IS NOT NULL")
    .all(journalId) as { decision: string }[];
  let found: Decided | null = null;
  for (const row of rows) {
    let decision: { kind?: unknown; principal?: unknown; at?: unknown };
    try {
      decision = JSON.parse(row.decision) as typeof decision;
    } catch {
      continue;
    }
    if (decision.kind !== "categorize" && decision.kind !== "accept") continue;
    if (typeof decision.principal !== "string" || decision.principal === "") continue;
    if (typeof decision.at !== "string") continue;
    const at = instant(decision.at);
    if (found === null || at < found.at) found = { at, principal: decision.principal };
  }
  return found;
}

interface NoteRow {
  at: string;
  actor: string;
  noted: number;
}

interface FileRow {
  at: string;
  actor: string;
  kind: string;
}

const FILE_KINDS = new Set(["receipt", "invoice", "check_image", "contract", "other"]);

/** The order of two steps made at the same instant: what made the entry before what was done to it. */
const STEP_ORDER: Readonly<Record<EntryHistoryEvent["kind"], number>> = {
  created: 0,
  posted: 1,
  noted: 2,
  attached: 3,
  reversed: 4,
};

export function entryMakers(
  service: ApplicationService,
  commands: EntryCommands,
  principal: AccessPrincipal | undefined,
): EntryMakers {
  const changes = changesState(service);
  const name = (who: string): ActorRef => actorOf(who, changes.labelFor(who));
  const events: EntryHistoryEvent[] = [];
  const add = (kind: EntryHistoryEvent["kind"], at: string, by: ActorRef, extra = {}) => {
    if (by.kind === "unknown") return;
    events.push({ kind, at: instant(at), by: wire(by), ...extra });
  };

  const postedCommit = changes.commitFor(commands.posted);
  const poster = makerOf(postedCommit);
  if (postedCommit) add("posted", postedCommit.at, poster);

  const decided = decisionOf(service, commands.journalId);
  const decider = decided ? name(decided.principal) : null;
  if (decided && decider) add("created", decided.at, decider);

  if (commands.reversed !== undefined) {
    const reversal = changes.commitFor(commands.reversed);
    if (reversal) add("reversed", reversal.at, makerOf(reversal));
  }

  const store = entriesStore(service);
  const notes = store
    .query(
      `SELECT at, actor, (workpaper IS NOT NULL OR external_ref IS NOT NULL OR payee_id IS NOT NULL
         OR payee_cleared <> 0 OR tax_tag IS NOT NULL OR tax_tag_cleared <> 0 OR business_pct IS NOT NULL
         OR business_pct_cleared <> 0) AS noted
       FROM entry_annotations WHERE journal_id=? ORDER BY seq`,
    )
    .all(commands.journalId) as NoteRow[];
  for (const row of notes) if (row.noted) add("noted", row.at, name(row.actor));
  const files = store
    .query("SELECT at, actor, kind FROM entry_attachments WHERE journal_id=? ORDER BY seq")
    .all(commands.journalId) as FileRow[];
  for (const row of files)
    add("attached", row.at, name(row.actor), {
      attachment: (FILE_KINDS.has(row.kind)
        ? row.kind
        : "other") as EntryHistoryEvent["attachment"],
    });

  events.sort(
    (left, right) =>
      (left.at < right.at ? -1 : left.at > right.at ? 1 : 0) ||
      STEP_ORDER[left.kind] - STEP_ORDER[right.kind],
  );
  const history =
    events.length <= MAX_EVENTS
      ? events
      : (() => {
          const first = events.filter(
            (event) => event.kind === "created" || event.kind === "posted",
          );
          const rest = events.filter(
            (event) => event.kind !== "created" && event.kind !== "posted",
          );
          return [...first, ...rest.slice(rest.length - (MAX_EVENTS - first.length))];
        })();

  // A person who decided the line approved what an agent or Rastrata then posted. When a person posted it, the
  // posting was their own approval, and the one who drafted it is in the history as its creator.
  const approver =
    decider !== null &&
    (decider.kind === "owner" || decider.kind === "person") &&
    (poster.kind === "agent" || poster.kind === "service") &&
    !sameActor(decider, poster)
      ? decider
      : null;

  return {
    ...(postedCommit && poster.kind !== "unknown"
      ? { postedBy: wire(poster), postedAt: instant(postedCommit.at) }
      : {}),
    ...(approver ? { approvedBy: wire(approver) } : {}),
    history,
    caller: callerActor(principal),
  };
}
