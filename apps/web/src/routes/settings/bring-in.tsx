import { historyWords } from "@rastrata/ui";
import { HistoryWorkspace } from "../history/page";

/** Settings, Bring in your books: opens directly into the migration workspace (just like Bank accounts
 * and Stripe open directly into their workspaces) rather than an intermediate launcher menu. Secondary
 * paths (Start from a date, Compare with Xero, Things to check) stay one click away in the header. */
export function BringInPage() {
  return <HistoryWorkspace title={historyWords.bringInTitle} />;
}
