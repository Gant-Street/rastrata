import { readAccountTags } from "../../account-tags.ts";
import { describePrincipal } from "../../agent/principal.ts";
import { ApplicationError } from "../../errors.ts";
import { calendarCoverage } from "../../calendar/kernel-calendar.ts";
import type { SliceHandlers } from "../types.ts";
import {
  buildSourceSnapshot,
  compileConsolidatedStatements,
  type AccountOverrideInput,
  type EliminationRuleInput,
  type GroupMemberInput,
  type SourceSnapshot,
} from "./logic.ts";
import { consolidationStore, type StoredConsolidationGroup } from "./store.ts";

export const consolidationHandlers: SliceHandlers = {
  "consolidation.source": async (input, { service }) => {
    const raw = input as {
      from?: string;
      asOf: string;
      workspaceId?: string;
      name?: string;
    };
    const setup = service.setupState();
    if (!setup) throw new ApplicationError("book_not_configured", "Book is not configured.");
    const { aggregate } = await service.readAggregate();
    const yearStart = `${raw.asOf.slice(0, 4)}-01-01`;
    const cov = calendarCoverage(aggregate.state.periods);
    const from = raw.from ?? (yearStart >= cov.startsOn ? yearStart : cov.startsOn);
    // The tax lines say which expense accounts are cost of goods sold, as on the business's own report.
    return buildSourceSnapshot(
      aggregate.state,
      {
        from,
        asOf: raw.asOf,
        workspaceId: raw.workspaceId?.trim() || "local",
        name: raw.name?.trim() || setup.name,
      },
      readAccountTags(service.store),
    );
  },

  "consolidation.compile": async (input, { service, access }) => {
    const by = describePrincipal(access.principal);
    const raw = input as {
      from: string;
      asOf: string;
      currency?: string;
      groupName?: string;
      sources: SourceSnapshot[];
      members?: GroupMemberInput[];
      eliminations?: EliminationRuleInput[];
      accountOverrides?: AccountOverrideInput[];
    };
    const { aggregate } = await service.readAggregate();
    return compileConsolidatedStatements(aggregate.state, {
      from: raw.from,
      asOf: raw.asOf,
      currency: raw.currency,
      groupName: raw.groupName,
      sources: raw.sources,
      members: raw.members,
      eliminations: raw.eliminations,
      accountOverrides: raw.accountOverrides,
      governedAt: service.now(),
      actor: by,
    });
  },

  "consolidation.groups": async (_input, { service }) => {
    const store = consolidationStore(service);
    return { groups: store.list() };
  },

  "consolidation.saveGroup": async (input, { service, operationId }) => {
    if (!operationId)
      throw new ApplicationError("invalid_operation_id", "Operation identity required");
    const raw = input as {
      id?: string;
      name: string;
      currency?: string;
      members: GroupMemberInput[];
      eliminations?: EliminationRuleInput[];
      accountOverrides?: AccountOverrideInput[];
    };
    const store = consolidationStore(service);
    return service.retainRequest(operationId, "consolidation.saveGroup", raw, () => {
      const setup = service.setupState();
      const id = raw.id?.trim() || `grp-${operationId.slice(0, 8)}`;
      const group: StoredConsolidationGroup = {
        id,
        name: raw.name.trim(),
        currency: (raw.currency ?? setup?.currency ?? "USD").toUpperCase(),
        members: raw.members.map((m) => ({
          workspaceId: m.workspaceId.trim(),
          name: m.name.trim(),
          ownershipPercent: m.ownershipPercent ?? "100",
          control: m.control ?? "controlled",
        })),
        eliminations: (raw.eliminations ?? []).map((e) => ({
          id: e.id.trim(),
          description: e.description.trim(),
          debitWorkspaceId: e.debitWorkspaceId.trim(),
          debitAccountCode: e.debitAccountCode.trim(),
          creditWorkspaceId: e.creditWorkspaceId.trim(),
          creditAccountCode: e.creditAccountCode.trim(),
          amount: e.amount ?? null,
        })),
        accountOverrides: raw.accountOverrides ?? [],
        updatedAt: service.now(),
      };
      return store.save(group);
    });
  },

  "consolidation.deleteGroup": async (input, { service, operationId }) => {
    if (!operationId)
      throw new ApplicationError("invalid_operation_id", "Operation identity required");
    const raw = input as { groupId: string };
    const store = consolidationStore(service);
    return service.retainRequest(operationId, "consolidation.deleteGroup", raw, () => {
      const deleted = store.remove(raw.groupId);
      return { deleted, groupId: raw.groupId };
    });
  },
};
