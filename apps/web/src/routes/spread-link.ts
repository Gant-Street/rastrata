import type { ApplicationOutputs } from "@rastrata/application/client-contracts";

type Spread = NonNullable<ApplicationOutputs["journal.get"]["spread"]>;

/** The new-schedule form, filled in from the line of an entry that journal.get says can be spread over months. */
export function spreadHref(
  entry: { readonly id: string; readonly date: string },
  spread: Spread,
  name: string,
): string {
  const params = new URLSearchParams({
    new: "1",
    journalId: entry.id,
    postingId: spread.postingId,
    kind: spread.kind,
    amount: spread.amount,
    name,
    date: entry.date,
    // What the schedule draws from is the account the entry paid into or took money in as. Equipment is
    // written down against another account, which the form knows.
    ...(spread.kind === "prepaid" ? { contraAccountId: spread.accountId } : {}),
    ...(spread.kind === "deferredRevenue" ? { allocationAccountId: spread.accountId } : {}),
  });
  return `/schedules?${params.toString()}`;
}
