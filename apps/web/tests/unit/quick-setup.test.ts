import { expect, test } from "bun:test";
import { setupNewBook } from "../../src/quick-setup";

test("setupNewBook fetches the selected template and configures the book with the owner token", async () => {
  const calls: { url: string; auth: string | null; body: Record<string, unknown> }[] = [];
  const result = await setupNewBook(
    { tokenFor: async () => "owner-jwt-123" },
    "wsp_1",
    {
      name: "  Northwind LLC  ",
      basis: "accrual",
      currency: "USD",
      templateId: "s-corporation",
    },
    {
      now: () => Date.UTC(2026, 11, 19),
      ask: async (url, init) => {
        const headers = new Headers(init?.headers);
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        calls.push({ url: String(url), auth: headers.get("authorization"), body });
        if (String(url) === "/v1/templates.get") {
          return Response.json({
            ok: true,
            data: {
              accounts: [
                {
                  code: "4000",
                  name: "Sales",
                  role: "income",
                  tags: { taxLine: "form1120S.line1a" },
                },
                { code: "1010", name: "Checking", role: "asset", tags: { cashFlowClass: "cash" } },
              ],
            },
          });
        }
        return Response.json({ ok: true, data: {} });
      },
    },
  );

  expect(result.ok).toBe(true);
  expect(calls).toHaveLength(2);
  expect(calls[0]).toEqual({
    url: "/v1/templates.get",
    auth: "Bearer owner-jwt-123",
    body: {
      version: "rastrata-application-v1",
      bookId: "local-book",
      input: { templateId: "s-corporation", basis: "accrual", addOns: [] },
    },
  });
  expect(calls[1]?.url).toBe("/v1/book.setup");
  expect(calls[1]?.auth).toBe("Bearer owner-jwt-123");
  expect(calls[1]?.body.input).toEqual({
    name: "Northwind LLC",
    currency: "USD",
    fiscalYear: 2000,
    fiscalYearStartMonth: 1,
    booksStartOn: "2026-01-01",
    periodModel: "monthly",
    basis: "accrual",
    accounts: [
      { code: "1010", name: "Checking", role: "asset", tags: { cashFlowClass: "cash" } },
      { code: "4000", name: "Sales", role: "income", tags: { taxLine: "form1120S.line1a" } },
    ],
  });
});

test("setupNewBook treats book_configuration_conflict as already configured", async () => {
  let step = 0;
  const result = await setupNewBook(
    { tokenFor: async () => "owner-jwt" },
    "wsp_1",
    { name: "Acme" },
    {
      ask: async () => {
        step += 1;
        if (step === 1) {
          return Response.json({
            ok: true,
            data: { accounts: [{ code: "1010", name: "Cash", role: "asset" }] },
          });
        }
        return Response.json(
          {
            ok: false,
            error: { code: "book_configuration_conflict", message: "Already configured" },
          },
          { status: 409 },
        );
      },
    },
  );
  expect(result.ok).toBe(true);
});
