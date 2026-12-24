import { localToday } from "@rastrata/ui/format";
import type { Account, QuickBookSetup, Result } from "./account";

const UNREACHABLE = "The service could not be reached. Try again in a moment.";

interface TemplateAccount {
  readonly code: string;
  readonly name: string;
  readonly role: string;
  readonly tags?: {
    readonly cashFlowClass?: string;
    readonly taxLine?: string;
    readonly roleKey?: string;
    readonly kind?: string;
  };
}

/**
 * Initialize a newly created business's books with a verified chart template so the owner lands
 * straight inside the app (or OAuth consent) without a multi-step setup wizard. Uses the owner's
 * own workspace token so the ledger audit trail attributes opening to them.
 */
export async function setupNewBook(
  account: Pick<Account, "tokenFor">,
  workspace: string,
  input: QuickBookSetup,
  options: {
    readonly ask?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    readonly now?: () => number;
  } = {},
): Promise<Result<void>> {
  const token = await account.tokenFor(workspace);
  if (!token) {
    return { ok: false, status: 0, code: "unavailable", message: UNREACHABLE, retryAfter: null };
  }
  const ask = options.ask ?? ((url, init) => fetch(url, init));
  const basis = input.basis ?? "cash";
  const currency = input.currency ?? "USD";
  const templateId = input.templateId ?? "sole-proprietor";
  const headers = {
    "content-type": "application/json",
    accept: "application/json",
    authorization: `Bearer ${token}`,
  };

  let templateRes: Response;
  try {
    templateRes = await ask("/v1/templates.get", {
      method: "POST",
      credentials: "omit",
      headers,
      body: JSON.stringify({
        version: "rastrata-application-v1",
        bookId: "local-book",
        input: { templateId, basis, addOns: [] },
      }),
    });
  } catch {
    return { ok: false, status: 0, code: "unavailable", message: UNREACHABLE, retryAfter: null };
  }
  const templateJson = (await templateRes.json().catch(() => null)) as {
    ok?: boolean;
    data?: { accounts?: readonly TemplateAccount[] };
    error?: { code?: string; message?: string };
  } | null;
  if (!templateRes.ok || !templateJson?.ok || !Array.isArray(templateJson.data?.accounts)) {
    return {
      ok: false,
      status: templateRes.status,
      code: templateJson?.error?.code ?? "setup_failed",
      message: templateJson?.error?.message ?? UNREACHABLE,
      retryAfter: null,
    };
  }

  const accounts = [...templateJson.data.accounts]
    .sort((a, b) => a.code.trim().localeCompare(b.code.trim(), "en", { numeric: true }))
    .map((item) => {
      const tags: Record<string, string> = {};
      if (item.tags?.cashFlowClass) tags.cashFlowClass = item.tags.cashFlowClass;
      if (item.tags?.taxLine) tags.taxLine = item.tags.taxLine;
      if (item.tags?.roleKey) tags.roleKey = item.tags.roleKey;
      if (item.tags?.kind) tags.kind = item.tags.kind;
      return {
        code: item.code.trim(),
        name: item.name.trim(),
        role: item.role,
        ...(Object.keys(tags).length > 0 ? { tags } : {}),
      };
    });

  const year = localToday(new Date((options.now ?? Date.now)())).slice(0, 4);
  let setupRes: Response;
  try {
    setupRes = await ask("/v1/book.setup", {
      method: "POST",
      credentials: "omit",
      headers,
      body: JSON.stringify({
        version: "rastrata-application-v1",
        bookId: "local-book",
        operationId: crypto.randomUUID(),
        input: {
          name: input.name.trim(),
          currency,
          fiscalYear: 2000,
          fiscalYearStartMonth: 1,
          booksStartOn: `${year}-01-01`,
          periodModel: "monthly",
          basis,
          accounts,
        },
      }),
    });
  } catch {
    return { ok: false, status: 0, code: "unavailable", message: UNREACHABLE, retryAfter: null };
  }
  const setupJson = (await setupRes.json().catch(() => null)) as {
    ok?: boolean;
    error?: { code?: string; message?: string };
  } | null;
  if (setupRes.ok && setupJson?.ok) return { ok: true, value: undefined };
  if (setupRes.status === 409 && setupJson?.error?.code === "book_configuration_conflict") {
    return { ok: true, value: undefined };
  }
  return {
    ok: false,
    status: setupRes.status,
    code: setupJson?.error?.code ?? "setup_failed",
    message: setupJson?.error?.message ?? UNREACHABLE,
    retryAfter: null,
  };
}
