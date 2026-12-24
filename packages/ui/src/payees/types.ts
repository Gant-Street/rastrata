/** The shapes the payees components are given. They mirror the service's replies (payees.totals,
 * payees.get, payees.test and payees.save) field for field, so the web app hands over what the service
 * said. Money is a wire amount ("-12.34"); a component never turns it into a number. */

export type PayeeDirection = "both" | "spent" | "received";

export interface PayeeTallyView {
  readonly received: string;
  readonly spent: string;
  readonly transactions: number;
}

export interface PayeeRefView {
  readonly id: string;
  readonly name: string;
}

export interface PayeeRowView extends PayeeTallyView {
  readonly payeeId: string;
  readonly name: string;
  readonly retired: boolean;
  readonly net: string;
  readonly firstOn: string;
  readonly lastOn: string;
}

export interface PayeeUnnamedView extends PayeeTallyView {
  readonly key: string;
  readonly text: string;
  readonly suggestedWords: string;
  readonly net: string;
  readonly firstOn: string;
  readonly lastOn: string;
  /** A check: its text says nobody's name, so its payee is set on the check itself rather than found by
   * words. Each check is a row of its own. */
  readonly check?: boolean | undefined;
  /** For a check, the entry its payee is set on. */
  readonly journalId?: string | undefined;
}

export interface PayeeAmbiguousView extends PayeeTallyView {
  readonly key: string;
  readonly text: string;
  readonly payees: readonly PayeeRefView[];
  readonly net: string;
  readonly firstOn: string;
  readonly lastOn: string;
}

/** What kind of entry the books made on their own: the three kinds of schedule, or anything else the books
 * work out by themselves (an exchange gain, say). */
export type PayeeMadeKind = "depreciation" | "prepaid" | "deferredRevenue" | "other";

/** Entries the books made on their own, one row for each schedule that made them. They are not bank text, so
 * nobody is asked to name a payee out of them. */
export interface PayeeMadeView extends PayeeTallyView {
  /** The schedule that made them, or null for the entries the books made some other way. */
  readonly scheduleId: string | null;
  /** The schedule's name, as the person gave it; empty for the other entries. */
  readonly name: string;
  readonly kind: PayeeMadeKind;
}

/** What a bounded list left out, added up. */
export interface PayeeRestView extends PayeeTallyView {
  readonly groups: number;
}

export interface PayeeTieView {
  readonly profitLossIncome: string;
  readonly profitLossExpenses: string;
  readonly income: string;
  readonly expenses: string;
  /** What each place adds up to over the whole range: the payees, the texts not named yet, the texts two
   * payees match equally, and the entries with no payee. */
  readonly places: {
    readonly payees: PayeeTallyView;
    readonly unnamed: PayeeTallyView;
    readonly ambiguous: PayeeTallyView;
    readonly noPayee: PayeeTallyView;
  };
  readonly matches: boolean;
}

export interface PayeeWarningView {
  readonly code: string;
  readonly message: string;
}

export interface PayeeReportData {
  readonly from: string;
  readonly to: string;
  readonly currency: string;
  readonly basis: "cash" | "accrual";
  readonly bookRevision: string;
  readonly payeesRevision: string;
  readonly populationHash: string;
  readonly direction: PayeeDirection;
  readonly rows: readonly PayeeRowView[];
  readonly rowCount: number;
  readonly page: number;
  readonly pageSize: number;
  readonly unnamed: readonly PayeeUnnamedView[];
  readonly unnamedCount: number;
  /** The page of the texts not named yet: the service pages them as it pages the payees. */
  readonly unnamedPage: number;
  readonly unnamedPageSize: number;
  readonly ambiguous: readonly PayeeAmbiguousView[];
  readonly ambiguousCount: number;
  readonly ambiguousRest: PayeeRestView;
  readonly noPayee: {
    readonly byHand: PayeeTallyView;
    readonly noBankText: PayeeTallyView;
    /** What the books made on their own, by the schedule that made it. */
    readonly madeByBooks: readonly PayeeMadeView[];
    /** The schedules past the ones listed, added up. */
    readonly madeByBooksRest: PayeeRestView;
  };
  readonly totals: PayeeTallyView;
  readonly tieOut: PayeeTieView;
  readonly inboxRead: boolean;
  readonly warnings: readonly PayeeWarningView[];
}

export interface PayeeView {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly words: readonly string[];
  readonly defaultAccountId: string | null;
  /** The payee's category: the account its transactions waiting for review are suggested, unless a rule
   * decides them. Null when it has none. */
  readonly categoryAccountId?: string | null | undefined;
  readonly note: string;
  readonly retired: boolean;
  readonly hasTaxDetails: boolean;
  readonly recordedAt: string;
  readonly principal: string;
}

export interface PayeeVersionView {
  readonly version: number;
  readonly name: string;
  readonly words: readonly string[];
  readonly categoryAccountId?: string | null | undefined;
  readonly note: string;
  readonly retired: boolean;
  readonly recordedAt: string;
  readonly principal: string;
  readonly via: string;
}

export interface PayeeTransactionView {
  readonly date: string;
  readonly journalId: string;
  readonly narration: string;
  readonly text: string;
  readonly textFrom: "counterparty" | "description" | "connector" | "narration" | "schedule" | null;
  readonly received: string;
  readonly spent: string;
  readonly accounts: string;
  readonly payee: PayeeRefView | null;
  readonly key: string | null;
  readonly reverses: string | null;
}

export interface PayeeSubjectView {
  readonly kind: "payee" | "unnamed" | "ambiguous" | "no_payee";
  readonly payeeId?: string | undefined;
  readonly key?: string | undefined;
  readonly text?: string | undefined;
  readonly why?: "by_hand" | "no_bank_text" | "made_by_books" | undefined;
  readonly scheduleId?: string | null | undefined;
  readonly payees?: readonly PayeeRefView[] | undefined;
}

export interface PayeeDetailData {
  readonly subject: PayeeSubjectView;
  readonly payee: PayeeView | null;
  readonly history: readonly PayeeVersionView[];
  readonly transactions: readonly PayeeTransactionView[];
  readonly count: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totals: PayeeTallyView;
  readonly from: string;
  readonly to: string;
  readonly inboxRead: boolean;
}

export interface PayeeTestData {
  readonly keys: readonly string[];
  readonly problems: readonly PayeeWarningView[];
  readonly matches: PayeeTallyView;
  readonly stays: PayeeTallyView;
  readonly fromUnnamed: PayeeTallyView;
  readonly fromAmbiguous: PayeeTallyView;
  readonly fromNowhere: PayeeTallyView;
  readonly taken: readonly { readonly payee: PayeeRefView; readonly tally: PayeeTallyView }[];
  readonly lost: PayeeTallyView;
  readonly tied: PayeeTallyView & { readonly payees: readonly PayeeRefView[] };
  readonly beaten: readonly { readonly payee: PayeeRefView; readonly tally: PayeeTallyView }[];
}

/** What the form for a payee holds, as typed. */
export interface PayeeFormValues {
  readonly name: string;
  /** One set of words to a row. */
  readonly words: string;
  readonly note: string;
  readonly retired: boolean;
}

/** One row of the report that can be opened: its transactions are read with `payees.get`. */
export type PayeeSubject =
  | { readonly kind: "payee"; readonly payeeId: string; readonly label: string }
  | {
      readonly kind: "unnamed";
      readonly key: string;
      readonly label: string;
      /** Words to start from if the person names a payee out of it. */
      readonly suggestedWords: string;
      /** One check, whose payee is set on the check itself. */
      readonly check?: boolean | undefined;
    }
  | {
      readonly kind: "ambiguous";
      readonly key: string;
      readonly label: string;
      readonly payees: readonly PayeeRefView[];
    }
  | {
      readonly kind: "no_payee";
      readonly why: "by_hand" | "no_bank_text";
      readonly label: string;
    }
  | {
      /** Entries the books made on their own: a schedule's, by its name, or the rest together. */
      readonly kind: "made_by_books";
      readonly scheduleId: string | null;
      readonly label: string;
    };
