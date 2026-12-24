/** How a payee's category reaches For review: as a proposer in the ingest lane's registry
 * (payees/proposer.ts says what it suggests and where it stands).
 *
 * It yields to rules and matches: the Inbox asks it after the other proposers and only for a line none of
 * them gave a rule's or a match's suggestion, and it leaves alone a line a rule decides even when that rule
 * cannot be applied. Its revision is a constant while no payee has a category, so a book that never sets
 * one is never asked to suggest again because of it; once one has, it changes with the payees (any of
 * whose words can move a line from one payee to another) and with the rules. The Inbox then suggests again
 * for the lines still waiting for review, and only for those: nothing drafted or posted is touched. */
import { compileEntry, firstMatch, prepareLine } from "../../rules/engine.ts";
import {
  createPayeeProposer,
  PAYEE_PROPOSER,
  PAYEE_PROPOSER_LOGIC,
} from "../../payees/proposer.ts";
import type { ApplicationService } from "../../service.ts";
import type { ApplicationStore } from "../../storage.ts";
import { type ProposerRegistration, registerProposer } from "../ingest/proposers.ts";
import { readRules, rulesRevision, rulesState } from "../rules/store.ts";
import { payeesRuntime, readPayeeState } from "./store.ts";

/** Whether any payee has a category, kept for the payees revision it was read at, so asking costs one
 * small query and not a reading of every payee before each read of For review. */
const categorised = new WeakMap<
  ApplicationStore,
  { readonly seq: number; readonly any: boolean }
>();

function anyCategory(store: ApplicationStore): { seq: number; any: boolean } {
  const seq =
    (store.query("SELECT MAX(seq) AS seq FROM payee_events").get() as { seq: number | null } | null)
      ?.seq ?? 0;
  const known = categorised.get(store);
  if (known && known.seq === seq) return known;
  const any = readPayeeState(store).payees.some((payee) => payee.categoryAccountId !== null);
  const fresh = { seq, any };
  categorised.set(store, fresh);
  return fresh;
}

export const payeesRegistration: ProposerRegistration = {
  name: PAYEE_PROPOSER,
  yieldsToRulesAndMatches: true,
  create(service: ApplicationService) {
    const state = readPayeeState(payeesRuntime(service).store);
    if (!state.payees.some((payee) => payee.categoryAccountId !== null))
      return createPayeeProposer([]);
    rulesState(service);
    const rules = readRules(service.store, "active").map(compileEntry);
    return createPayeeProposer(state.payees, {
      decidedByRule: (item) =>
        item.line.kind === "bankLine" &&
        firstMatch(rules, prepareLine(item.line, item.ledgerAccountId)) !== null,
    });
  },
  revision(service: ApplicationService) {
    const { seq, any } = anyCategory(payeesRuntime(service).store);
    if (!any) return `${PAYEE_PROPOSER}:none`;
    rulesState(service);
    return [PAYEE_PROPOSER, PAYEE_PROPOSER_LOGIC, seq, rulesRevision(service.store)].join(":");
  },
};

registerProposer(payeesRegistration);
