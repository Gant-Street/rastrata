import type { ApplicationInputs, ApplicationOutputs } from "@rastrata/application/client-contracts";
import type { PayeeSubject } from "@rastrata/ui/payees/types";
import type { PayeesScreenState } from "@rastrata/ui/payees/url-state";

/** What the By payee screen asks of the service, and the small pure helpers around it, so the page is wiring
 * and these are held by tests. Nothing here reads a clock or the page. */

/** The dates every read of the screen shares. */
export interface Shared {
  readonly asOf: string;
  readonly from: string;
  /** A book revision the address pinned, when a link asked for one. */
  readonly revision?: string | undefined;
}

const pinned = (shared: Shared) =>
  shared.revision !== undefined ? { revision: shared.revision } : {};

/** The report: the dates, the side to list, the page of payees and the page of the texts not named yet. The
 * defaults are left out, so the request is as small as the address. */
export function totalsInput(
  state: PayeesScreenState,
  shared: Shared,
  unnamedPage = 1,
): ApplicationInputs["payees.totals"] {
  return {
    asOf: shared.asOf,
    from: shared.from,
    ...pinned(shared),
    ...(state.direction !== "both" ? { direction: state.direction } : {}),
    ...(state.page !== 1 ? { page: state.page } : {}),
    ...(unnamedPage !== 1 ? { unnamedPage } : {}),
  };
}

/** What a row of the report is made of: exactly one thing to read, named the way the service names it. */
export function subjectInput(
  subject: PayeeSubject,
): Pick<
  ApplicationInputs["payees.get"],
  "payeeId" | "unnamed" | "ambiguous" | "noPayee" | "scheduleId"
> {
  switch (subject.kind) {
    case "payee":
      return { payeeId: subject.payeeId };
    case "unnamed":
      return { unnamed: subject.key };
    case "ambiguous":
      return { ambiguous: subject.key };
    case "no_payee":
      return { noPayee: subject.why };
    case "made_by_books":
      return {
        noPayee: "made_by_books",
        ...(subject.scheduleId !== null ? { scheduleId: subject.scheduleId } : {}),
      };
  }
}

export function detailInput(
  subject: PayeeSubject,
  shared: Shared,
  page: number,
): ApplicationInputs["payees.get"] {
  return {
    ...subjectInput(subject),
    asOf: shared.asOf,
    from: shared.from,
    ...pinned(shared),
    ...(page !== 1 ? { page } : {}),
  };
}

/** Reading a payee on its own, to change it: one transaction is enough, since only the payee is wanted. */
export function payeeInput(payeeId: string, shared: Shared): ApplicationInputs["payees.get"] {
  return { payeeId, asOf: shared.asOf, from: shared.from, ...pinned(shared), pageSize: 1 };
}

/** What some words would find, in the dates on screen. For a payee being changed, its own transactions are
 * the ones it keeps or loses. */
export function testInput(
  words: readonly string[],
  shared: Shared,
  payeeId?: string,
): ApplicationInputs["payees.test"] {
  return {
    words,
    asOf: shared.asOf,
    from: shared.from,
    ...pinned(shared),
    ...(payeeId !== undefined ? { payeeId } : {}),
  };
}

/** The request that names or changes a payee. A change names the version it changes, so a payee changed
 * since the form was opened is refused and not overwritten. */
export function saveInput(
  fields: { name: string; words: readonly string[]; note: string; retired: boolean },
  changing: { id: string; version: number } | null,
): ApplicationInputs["payees.save"] {
  return {
    name: fields.name,
    words: [...fields.words],
    note: fields.note,
    ...(changing
      ? { payeeId: changing.id, expectedVersion: changing.version, retired: fields.retired }
      : {}),
  };
}

/** Setting or clearing a payee's category from its sheet: only the category changes, on the version that was
 * read, so a payee changed since is refused and not overwritten. */
export function categoryInput(
  payee: { id: string; version: number },
  accountId: string | null,
): ApplicationInputs["payees.save"] {
  return { payeeId: payee.id, expectedVersion: payee.version, categoryAccountId: accountId };
}

/** The retained write of a payee's category: one per payee, apart from the form's, so a category chosen on
 * the sheet and a change in the form never wait on each other. */
export const categoryWorkflow = (payeeId: string): string => `payees:category:${payeeId}`;

/** The retained write's name: one pending save per payee, and one for a payee being named. */
export const saveWorkflow = (changing: { id: string } | null): string =>
  `payees:save:${changing ? changing.id : "new"}`;

type PayeeRecord = ApplicationOutputs["payees.list"]["payees"][number];

/** Naming a text as a payee the person already has: its words become these (its own, then the ones typed),
 * and its name, note and whether it is retired stay as they are. It names the version it read, so a payee
 * changed since is refused and not overwritten. */
export function addToInput(
  payee: Pick<PayeeRecord, "id" | "version" | "name" | "note" | "retired">,
  words: readonly string[],
): ApplicationInputs["payees.save"] {
  return saveInput(
    {
      name: payee.name,
      words,
      note: payee.note,
      retired: payee.retired,
    },
    payee,
  );
}

/** A new payee named from a check: the name alone, since a check's text says nobody's name. */
export const checkPayeeInput = (name: string): ApplicationInputs["payees.save"] => ({
  name,
  words: [],
  note: "",
});

/** Giving a check its payee: the payee is set on the check's entry, which changes nothing else about it. */
export const checkPayeeOnEntry = (
  journalId: string,
  payeeId: string,
): ApplicationInputs["entries.annotate"] => ({ journalId, payeeId });

/** The retained write that sets something on an entry: the same name the entry's own page uses, so a change
 * waiting there and one made here are never two. */
export const annotateWorkflow = (journalId: string): string => `entry:annotate:${journalId}`;

/** A page of the payee list, retired ones too: naming a text with a retired payee's name is that payee. */
const payeesListInput = (page: number): ApplicationInputs["payees.list"] => ({
  includeRetired: true,
  pageSize: 200,
  ...(page !== 1 ? { page } : {}),
});

/** Every payee the person has, read a page at a time (at most 50 pages). */
export async function allPayees(
  read: (input: ApplicationInputs["payees.list"]) => Promise<ApplicationOutputs["payees.list"]>,
): Promise<PayeeRecord[]> {
  const all: PayeeRecord[] = [];
  for (let page = 1; page <= 50; page++) {
    const list = await read(payeesListInput(page));
    all.push(...list.payees);
    if (list.payees.length === 0 || all.length >= list.count) break;
  }
  return all;
}

/** Where a schedule is, opened. */
export const scheduleHref = (scheduleId: string): string =>
  `/schedules?${new URLSearchParams({ schedule: scheduleId }).toString()}`;

/** Where one of the entries is. */
export const entryHref = (journalId: string): string => `/journal/${encodeURIComponent(journalId)}`;

/** Where the 1099 vendors of a year are. */
export const vendorsHref = (taxYear: number | undefined): string =>
  taxYear === undefined ? "/tax?tab=vendors" : `/tax?tab=vendors&year=${taxYear}`;

/** A file name for a download that cannot carry anything but plain characters, whatever the service said. */
export function safeDownloadName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+/, "");
  return cleaned === "" ? "download" : cleaned.slice(0, 120);
}

/** Where this screen opens a payee for some dates: what the 1099 tab links to. The payee is the vendor's own
 * id, so the link opens the same one. */
export function payeeHref(payeeId: string, from: string, to: string): string {
  const query = new URLSearchParams({ from, to, payee: payeeId });
  return `/reports/payees?${query.toString()}`;
}
