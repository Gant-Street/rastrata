import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { manifestToInstallPayload, runPluginSync } from "@gantstreet/rastrata-plugin-sdk/runner";
import { mockHttp } from "@gantstreet/rastrata-plugin-sdk/testing";
import { rampPlugin } from "@rastrata/plugin-ramp";
import { pullRamp, RAMP_HOSTED_MANIFEST } from "../src/agent/index.ts";
import { ApplicationHttp } from "../src/http.ts";
import { LocalBookService } from "../src/local.ts";
import { APPLICATION_API_VERSION, BUSINESS_PERMISSIONS } from "../src/schema.ts";

const SAMPLE_PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF\n");

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn();
});

describe("@rastrata/plugin-ramp end-to-end sync", () => {
  test("pushes Ramp PDF receipt via X-Upload-For: evidence and carries it onto the posted journal entry and Accountant Pack", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rastrata-ramp-e2e-"));
    const service = await LocalBookService.open(join(dir, "book.sqlite"));
    cleanup.push(() => {
      service.close();
      rmSync(dir, { recursive: true, force: true });
    });

    const ownerKey = `rso_${"R".repeat(43)}`;
    const appHttp = new ApplicationHttp(
      service,
      { bookId: service.bookId, permissions: BUSINESS_PERMISSIONS },
      { ownerKey },
    );
    const rastrataFetch: typeof fetch = (async (
      input: string | URL | Request,
      init?: RequestInit,
    ) =>
      appHttp.fetch(input instanceof Request ? input : new Request(input, init))) as typeof fetch;

    const ownerCall = async (name: string, input: unknown = {}, operationId?: string) => {
      const res = await rastrataFetch(`http://127.0.0.1:4010/v1/${name}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${ownerKey}`,
        },
        body: JSON.stringify({
          version: APPLICATION_API_VERSION,
          bookId: service.bookId,
          input,
          ...(operationId ? { operationId } : {}),
        }),
      });
      return JSON.parse(await res.text());
    };

    expect(
      (
        await ownerCall(
          "book.setup",
          {
            name: "Gant Street LLC",
            currency: "USD",
            fiscalYear: 2026,
            fiscalYearStartMonth: 1,
            basis: "cash",
            periodModel: "monthly",
            accounts: [
              {
                code: "1000",
                name: "Business checking",
                role: "asset",
                tags: { cashFlowClass: "cash" },
              },
              { code: "2010", name: "Ramp Card", role: "liability" },
              {
                code: "3000",
                name: "Owner capital",
                role: "equity",
                tags: { cashFlowClass: "financing" },
              },
              { code: "4000", name: "Sales", role: "income" },
              { code: "6090", name: "Office expense", role: "expense" },
            ],
          },
          crypto.randomUUID(),
        )
      ).ok,
    ).toBe(true);

    // Install official Ramp plugin mapped to 2010 Ramp Card
    expect(
      (
        await ownerCall(
          "plugins.install",
          {
            manifest: manifestToInstallPayload(rampPlugin.manifest),
            accountMap: [{ accountKey: "ramp:biz_01:card:usd", ledgerAccountId: "2010" }],
          },
          crypto.randomUUID(),
        )
      ).ok,
    ).toBe(true);

    // Mint least-privilege rsp_ plugin token
    const tokenRes = await ownerCall(
      "plugins.createToken",
      { pluginId: "ramp", label: "Ramp CLI sync" },
      crypto.randomUUID(),
    );
    expect(tokenRes.ok).toBe(true);
    const pluginToken = tokenRes.data.token as string;

    const providerFetch = mockHttp({
      "GET https://api.ramp.com/developer/v1/business": { body: { id: "biz_01" } },
      "GET https://api.ramp.com/developer/v1/transactions?state=CLEARED&page_size=100": {
        body: {
          page: { next: null },
          data: [
            {
              id: "tx_e2e_1",
              amount: 149.0,
              currency_code: "USD",
              merchant_name: "Linear",
              memo: "Annual issue tracker renewal",
              state: "CLEARED",
              user_transaction_time: "2026-11-15T12:00:00Z",
            },
          ],
        },
      },
      "GET https://api.ramp.com/developer/v1/receipts?include_ocr_data=true&page_size=100": {
        body: {
          page: { next: null },
          data: [
            {
              id: "rcpt_e2e_1",
              transaction_id: "tx_e2e_1",
              receipt_url: "https://api.ramp.com/developer/v1/receipts/rcpt_e2e_1/file",
              ocr_data: { merchant_name: "Linear", total: "149.00" },
            },
          ],
        },
      },
      "GET https://api.ramp.com/developer/v1/receipts/rcpt_e2e_1/file": {
        body: SAMPLE_PDF,
        headers: { "content-type": "application/pdf" },
      },
    });

    const syncResult = await runPluginSync(rampPlugin, {
      endpoint: "http://127.0.0.1:4010",
      bookId: service.bookId,
      token: pluginToken,
      auth: { apiKey: "ramp_tok_e2e" },
      config: { includeReceipts: true },
      providerFetch,
      rastrataFetch,
    });
    expect(syncResult.ok).toBe(true);
    expect(syncResult.totals.newCount).toBe(1);

    // Categorize & post in For review without adding any manual note — Ramp receipt & memo carry automatically!
    const inbox = await ownerCall("inbox.list", { filter: { status: ["new", "proposed"] } });
    const itemId = inbox.data.items[0].id as string;
    const inboxAttachmentSha = inbox.data.items[0].line.attachments[0].sha256 as string;
    expect(inbox.data.items[0].line.attachments[0].filename).toBe("2026-11-15-linear-receipt.pdf");

    // Owner can preview/download the Ramp PDF receipt while the transaction is STILL unposted in For review!
    const unpostedDl = await rastrataFetch(
      `http://127.0.0.1:4010/v1/evidence/${inboxAttachmentSha}`,
      {
        headers: { authorization: `Bearer ${ownerKey}` },
      },
    );
    expect(unpostedDl.status).toBe(200);
    expect(unpostedDl.headers.get("content-type")).toBe("application/pdf");
    expect(new Uint8Array(await unpostedDl.arrayBuffer())).toEqual(SAMPLE_PDF);

    expect(
      (
        await ownerCall(
          "inbox.categorize",
          { itemIds: [itemId], accountId: "6090" },
          crypto.randomUUID(),
        )
      ).ok,
    ).toBe(true);
    const posted = await ownerCall("inbox.post", { itemIds: [itemId] }, crypto.randomUUID());
    expect(posted.ok).toBe(true);
    const journalId = posted.data.results[0].journalId as string;

    const entry = await ownerCall("journal.get", { journalId });
    expect(entry.ok).toBe(true);
    expect(entry.data.workpaper).toContain("Annual issue tracker renewal");
    expect(entry.data.annotation.externalRef).toBe("tx_e2e_1");
    expect(entry.data.annotation.attachments).toHaveLength(1);
    const sha = entry.data.annotation.attachments[0].sha256 as string;

    // Owner downloads the exact Ramp PDF receipt via GET /v1/evidence/:sha256
    const dl = await rastrataFetch(`http://127.0.0.1:4010/v1/evidence/${sha}`, {
      headers: { authorization: `Bearer ${ownerKey}` },
    });
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-type")).toBe("application/pdf");
    expect(new Uint8Array(await dl.arrayBuffer())).toEqual(SAMPLE_PDF);

    // Accountant pack includes both workpapers.csv and evidence.csv with the Ramp receipt SHA-256
    const pack = await ownerCall("taxAccountant.build", { taxYear: 2026 });
    expect(pack.ok).toBe(true);
    const files = pack.data.files as { path: string; content: string }[];
    expect(files.find((f) => f.path === "workpapers.csv")?.content).toContain("tx_e2e_1");
    expect(files.find((f) => f.path === "evidence.csv")?.content).toContain(sha);
  });

  test("hosted pullRamp downloads pre-signed S3 receipts without leaking Bearer auth and pushes cleanly via plugins.push", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rastrata-ramp-hosted-"));
    const service = await LocalBookService.open(join(dir, "book.sqlite"));
    cleanup.push(() => {
      service.close();
      rmSync(dir, { recursive: true, force: true });
    });

    const ownerKey = `rso_${"H".repeat(43)}`;
    const appHttp = new ApplicationHttp(
      service,
      { bookId: service.bookId, permissions: BUSINESS_PERMISSIONS },
      { ownerKey },
    );
    const call = async (name: string, input: unknown = {}, operationId?: string) => {
      const res = await appHttp.fetch(
        new Request(`http://127.0.0.1:4010/v1/${name}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${ownerKey}`,
          },
          body: JSON.stringify({
            version: APPLICATION_API_VERSION,
            bookId: service.bookId,
            input,
            ...(operationId ? { operationId } : {}),
          }),
        }),
      );
      return JSON.parse(await res.text());
    };

    expect(
      (
        await call(
          "book.setup",
          {
            name: "Gant Street LLC",
            currency: "USD",
            fiscalYear: 2026,
            fiscalYearStartMonth: 1,
            basis: "cash",
            periodModel: "monthly",
            accounts: [
              { code: "1000", name: "Checking", role: "asset", tags: { cashFlowClass: "cash" } },
              { code: "2010", name: "Ramp Card", role: "liability" },
              {
                code: "3000",
                name: "Equity",
                role: "equity",
                tags: { cashFlowClass: "financing" },
              },
              { code: "4000", name: "Sales", role: "income" },
              { code: "6090", name: "Software", role: "expense" },
            ],
          },
          crypto.randomUUID(),
        )
      ).ok,
    ).toBe(true);

    expect(
      (
        await call(
          "plugins.install",
          {
            manifest: RAMP_HOSTED_MANIFEST,
            accountMap: [{ accountKey: "ramp:biz_s3:card:usd", ledgerAccountId: "2010" }],
          },
          crypto.randomUUID(),
        )
      ).ok,
    ).toBe(true);

    let s3SawAuthHeader = false;
    const fakeRampFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const auth = new Headers(init?.headers).get("authorization");
      if (url.startsWith("https://ramp-receipts-prod.s3.amazonaws.com/")) {
        if (auth !== null) s3SawAuthHeader = true;
        return new Response(SAMPLE_PDF, {
          status: 200,
          headers: { "content-type": "application/pdf" },
        });
      }
      expect(auth).toBe("Bearer ramp_oauth_token");
      if (url.includes("/developer/v1/transactions")) {
        return new Response(
          JSON.stringify({
            page: { next: null },
            data: [
              {
                id: "tx_s3_1",
                amount: 79.5,
                currency_code: "USD",
                merchant_name: "Cloudflare",
                merchant_descriptor: "CLOUDFLARE INC",
                sk_category_name: "Software",
                memo: "Workers & D1 hosting",
                state: "CLEARED",
                user_transaction_time: "2026-04-12T10:00:00Z",
                settlement_date: "2026-04-13T00:00:00Z",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/developer/v1/receipts")) {
        return new Response(
          JSON.stringify({
            page: { next: null },
            data: [
              {
                id: "rcpt_s3_1",
                transaction_id: "tx_s3_1",
                receipt_url:
                  "https://ramp-receipts-prod.s3.amazonaws.com/receipts/rcpt_s3_1.pdf?X-Amz-Signature=abc",
                ocr_data: { merchant_name: "Cloudflare", total: "79.50" },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const summary = await pullRamp(
      {
        fetch: fakeRampFetch,
        now: () => Date.parse("2026-04-14T00:00:00Z"),
        upload: async ({ bytes, mediaType, name, purpose }) => {
          const res = await appHttp.fetch(
            new Request("http://127.0.0.1:4010/v1/uploads", {
              method: "POST",
              headers: {
                authorization: `Bearer ${ownerKey}`,
                "content-type": mediaType,
                "x-upload-for": purpose,
                "x-upload-name": name,
              },
              body: bytes as unknown as BodyInit,
            }),
          );
          const body = JSON.parse(await res.text());
          expect(body.ok).toBe(true);
          return body.data.sha256 as string;
        },
        push: async (input) => {
          const res = await call("plugins.push", input, crypto.randomUUID());
          expect(res.ok).toBe(true);
          return res.data;
        },
      },
      {
        accessToken: "ramp_oauth_token",
        env: "production",
        businessId: "biz_s3",
        cursor: null,
      },
    );

    expect(s3SawAuthHeader).toBe(false);
    expect(summary.finished).toBe(true);
    expect(summary.transactions).toBe(1);
    expect(summary.receipts).toBe(1);
    expect(summary.newCount).toBe(1);
    expect(summary.accountKey).toBe("ramp:biz_s3:card:usd");
  });
});
