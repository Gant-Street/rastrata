/** Warms the `HELD` reads of a screen when a person points at, presses or focuses a link to it
 * (preload.ts, app-link.tsx). Pointer-enter to click takes 100–250 ms while a pod read takes ~50 ms,
 * so even a cold first visit to Transactions, All, Accounts, Reports, Rules, Tax or Settings finds
 * its data already in `held` memory and paints on Frame 0 with zero blank frames or skeleton flash.
 *
 * Kept tiny and free of UI/route imports so it never adds weight to the critical first script. */
import type {
  ApplicationInputs,
  BookContext,
  ReportCalendar,
} from "@rastrata/application/client-contracts";
import { localToday } from "@rastrata/ui/format";
import { BrowserApplicationClient } from "./application-client";
import { peekValue } from "./held";
import { serverFilter, viewFromAddress } from "./routes/ingest/view";

const JOURNAL_TYPES = new Set(["bank", "stripe", "manual", "opening"]);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const REVISION = /^(0|[1-9][0-9]{0,18})$/;
const PAGE = /^[1-9][0-9]{0,5}$/;

/** Computes the exact `from`/`asOf` range `StatementPage` requests for `search` using an already-held
 * `reports.calendar`, so hovering a KPI card on Home or a report row on `/reports` pre-warms the
 * exact `reports.get` / `reports.cashFlow` / `reports.generalLedger` key before click. */
function reportRangeFromSearch(
  query: URLSearchParams,
  calendar: ReportCalendar,
): { readonly from: string; readonly asOf: string } | null {
  const years = calendar.fiscalYears;
  if (years.length === 0) return null;
  const fromParam = query.get("from");
  const toParam = query.get("to") ?? query.get("asOf");
  if (
    fromParam &&
    toParam &&
    ISO_DATE.test(fromParam) &&
    ISO_DATE.test(toParam) &&
    fromParam <= toParam
  ) {
    return { from: fromParam, asOf: toParam };
  }
  if (query.get("period") && query.get("period") !== "fiscalYearToDate") return null;
  const today = localToday();
  const containing = years.find((y) => y.startsOn <= today && today <= y.endsOn);
  const year = containing ?? [...years].sort((a, b) => a.startsOn.localeCompare(b.startsOn)).at(-1);
  if (!year) return null;
  const asOf = containing && today < year.endsOn ? today : year.endsOn;
  return { from: year.startsOn, asOf };
}

let sharedClient: BrowserApplicationClient | undefined;
function getClient(): BrowserApplicationClient | null {
  if (typeof window === "undefined") return null;
  if (!sharedClient) {
    try {
      sharedClient = new BrowserApplicationClient(window.localStorage);
    } catch {
      return null;
    }
  }
  return sharedClient;
}

/** Build the exact `journal.list` input `JournalPage` requests for `search`, so a hover prefetch
 * shares the identical `held` key. Returns `null` when a search query is present (searches are not held). */
function journalInputFromSearch(search: string): ApplicationInputs["journal.list"] | null {
  const query = new URLSearchParams(search);
  const text = (query.get("text") ?? "").trim();
  if (text !== "") return null;
  const rawPage = Number(query.get("page") ?? "1");
  const page = Number.isInteger(rawPage) && rawPage > 1 ? rawPage : 1;
  const from = query.get("from") ?? "";
  const to = query.get("to") ?? "";
  const accountId = query.get("accountId") ?? "";
  const status = query.get("status") ?? "";
  const type = query.get("type") ?? "";
  const hasRange = ISO_DATE.test(from) && ISO_DATE.test(to) && from <= to;
  return {
    page,
    ...(hasRange ? { from, to } : {}),
    ...(accountId ? { accountId } : {}),
    ...(status === "Posted" || status === "Draft" ? { status } : {}),
    ...(JOURNAL_TYPES.has(type) ? { type: type as "bank" | "stripe" | "manual" | "opening" } : {}),
  };
}

/** Ask the service for the `HELD` reads of `target` ahead of the click. Only runs once a book is
 * already open (so signed-out, setup, and test pages fire zero speculative requests), never throws,
 * and is a zero-network no-op when the answer is already fresh in `held`. */
export function preloadData(target: URL): void {
  const client = getClient();
  if (!client) return;
  const book = peekValue<BookContext>(client.bookId, "book.get", {});
  if (!book?.enabled || !book.setup) return;

  const path = target.pathname.replace(/\/+$/, "") || "/";
  const warm = <K extends keyof ApplicationInputs & string>(
    op: K,
    input: ApplicationInputs[K],
  ): void => {
    void client.read(op as never, input as never).catch(() => {});
  };

  if (path === "/") {
    warm("reports.calendar", {});
    warm("inbox.summary", {});
    warm("accounts.list", {});
    warm("reconcile.status", {});
    warm("periods.list", {});
    return;
  }
  if (path === "/inbox") {
    const view = viewFromAddress(target.search);
    warm("inbox.list", {
      filter: serverFilter(view.tab, view.filters),
      sort: view.filters.sort,
      page: 1,
      pageSize: 50,
    });
    warm("inbox.summary", {});
    warm("accounts.list", {});
    return;
  }
  if (path === "/journal") {
    const input = journalInputFromSearch(target.search);
    if (input) warm("journal.list", input);
    warm("inbox.summary", {});
    warm("periods.list", {});
    return;
  }
  if (path.startsWith("/journal/") && path !== "/journal/new") {
    const rawId = path.slice("/journal/".length);
    let journalId = rawId;
    try {
      journalId = decodeURIComponent(rawId);
    } catch {
      // Keep raw id when malformed.
    }
    if (journalId) {
      const query = new URLSearchParams(target.search);
      const revision = query.get("revision");
      warm("journal.get", {
        journalId,
        ...(revision && REVISION.test(revision) ? { revision } : {}),
      });
    }
    return;
  }
  if (path === "/accounts") {
    warm("accounts.list", {});
    warm("periods.list", {});
    warm("taxLines.list", {});
    return;
  }
  if (path === "/ledger") {
    warm("accounts.list", {});
    warm("periods.list", {});
    warm("taxLines.list", {});
    const query = new URLSearchParams(target.search);
    const accountId = query.get("accountId");
    const revision = query.get("revision");
    if (accountId && !revision) warm("reconcile.list", { accountId, page: 1 });
    return;
  }
  if (path === "/reports") {
    warm("reports.calendar", {});
    if (target.search && target.search !== "?") {
      const calendar = peekValue<ReportCalendar>(client.bookId, "reports.calendar", {});
      if (calendar) {
        const query = new URLSearchParams(target.search);
        const range = reportRangeFromSearch(query, calendar);
        if (range) {
          const tab = query.get("tab") ?? "profit-loss";
          const by = query.get("by") === "month" ? "month" : "total";
          const revParam = query.get("revision");
          const revision = revParam && REVISION.test(revParam) ? revParam : undefined;
          const base = {
            asOf: range.asOf,
            from: range.from,
            ...(revision ? { revision } : {}),
          };
          const compareParam = query.get("compare");
          const compare =
            by === "month"
              ? undefined
              : compareParam === "previous-period"
                ? ("previousPeriod" as const)
                : compareParam === "previous-year"
                  ? ("previousYear" as const)
                  : undefined;
          const share =
            by !== "month" && query.get("share") === "income" ? ("income" as const) : undefined;
          if (tab === "cash-flow") {
            warm("reports.cashFlow", { ...base, ...(compare ? { compare } : {}) });
          } else if (tab === "general-ledger") {
            const pageText = query.get("page");
            const page =
              pageText && PAGE.test(pageText) && Number(pageText) <= 100000 ? Number(pageText) : 1;
            warm("reports.generalLedger", { ...base, page });
          } else if (
            (tab === "profit-loss" || tab === "balance-sheet" || tab === "trial-balance") &&
            by !== "month"
          ) {
            warm("reports.get", {
              ...base,
              ...(compare ? { compare } : {}),
              ...(share ? { share } : {}),
            });
          }
        }
      }
    }
    return;
  }
  if (path === "/payees" || path === "/reports/payees") {
    warm("reports.calendar", {});
    return;
  }
  if (path === "/rules") {
    warm("rules.list", {});
    warm("accounts.list", {});
    warm("classifier.status", {});
    return;
  }
  if (path === "/periods" || path === "/settings/accounting") {
    warm("periods.list", {});
    return;
  }
  if (path === "/tax") {
    const rawYear = Number(new URLSearchParams(target.search).get("year") ?? "");
    warm(
      "taxSummary.get",
      Number.isInteger(rawYear) && rawYear >= 1900 && rawYear <= 2200 ? { taxYear: rawYear } : {},
    );
    return;
  }
  if (path === "/reconcile") {
    warm("reconcile.status", { all: true });
    warm("reconcile.list", { page: 1 });
    return;
  }
  if (path === "/import") {
    warm("accounts.list", {});
    warm("import.history", {});
    warm("import.presets", {});
    return;
  }
  if (path === "/settings/banks") {
    warm("banks.status", {});
    warm("accounts.list", {});
    return;
  }
  if (path === "/settings/bankfeed") {
    warm("bankfeed.status", {});
    warm("accounts.list", {});
    return;
  }
  if (path === "/settings/stripe" || path === "/accounts/stripe") {
    warm("stripe.status", {});
    warm("accounts.list", {});
    return;
  }
  if (path === "/settings/ramp") {
    warm("plugins.status", { pluginId: "ramp" });
    warm("accounts.list", {});
    return;
  }
  if (path === "/settings/agent") {
    warm("tokens.list", {});
    return;
  }
  if (path === "/settings/plugins") {
    warm("plugins.list", {});
    warm("accounts.list", {});
  }
}
