import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { manifestToInstallPayload } from "@gantstreet/rastrata-plugin-sdk/runner";
import { testPlugin } from "@gantstreet/rastrata-plugin-sdk/testing";
import { rampPlugin } from "../src/index.ts";

const SAMPLE_PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF\n");

describe("@rastrata/plugin-ramp", () => {
  test("manifest.json matches manifestToInstallPayload(rampPlugin.manifest)", () => {
    const file = JSON.parse(readFileSync(join(import.meta.dir, "..", "manifest.json"), "utf8"));
    expect(file).toEqual(manifestToInstallPayload(rampPlugin.manifest));
  });

  test("passes all five SDK invariants with cleared charges, refunds, cardholder memos, and OCR receipts", async () => {
    const report = await testPlugin(rampPlugin, {
      config: { includeReceipts: true },
      now: () => "2026-11-28T12:00:00.000Z",
      routes: {
        "GET https://api.ramp.com/developer/v1/business": {
          body: { id: "biz_gant_01", business_name_legal: "Gant Street LLC" },
        },
        "GET https://api.ramp.com/developer/v1/transactions?state=CLEARED&page_size=100": {
          body: {
            page: { next: null },
            data: [
              {
                id: "tx_apple_01",
                amount: 2181.91,
                currency_code: "USD",
                merchant_name: "Apple Store",
                merchant_descriptor: "APPLE.COM/BILL",
                sk_category_name: "Office Equipment",
                memo: "iPhone Pro for business testing (50/50 split)",
                state: "CLEARED",
                user_transaction_time: "2026-11-17T16:40:00Z",
                settlement_date: "2026-11-18T00:00:00Z",
                card_holder: { first_name: "Eric", last_name: "Founder" },
              },
              {
                id: "tx_refund_02",
                amount: -25.0,
                currency_code: "USD",
                merchant_name: "Figma",
                merchant_descriptor: "FIGMA REFUND",
                state: "CLEARED",
                user_transaction_time: "2026-11-19T10:00:00Z",
                settlement_date: "2026-11-19T00:00:00Z",
              },
              {
                id: "tx_pending_ignored",
                amount: 99.0,
                currency_code: "USD",
                merchant_name: "Pending Hold",
                state: "PENDING",
                user_transaction_time: "2026-11-20T10:00:00Z",
              },
            ],
          },
        },
        "GET https://api.ramp.com/developer/v1/receipts?include_ocr_data=true&page_size=100": {
          body: {
            page: { next: null },
            data: [
              {
                id: "rcpt_apple_01",
                transaction_id: "tx_apple_01",
                receipt_url: "https://api.ramp.com/developer/v1/receipts/rcpt_apple_01/file",
                ocr_data: {
                  merchant_name: "Apple Store",
                  currency_code: "USD",
                  total: "2181.91",
                  line_items: [
                    { name: "iPhone 17 Pro", quantity: 1, total_price: "2099.00" },
                    { name: "Silicone Case", quantity: 1, total_price: "82.91" },
                  ],
                },
              },
            ],
          },
        },
        "GET https://api.ramp.com/developer/v1/receipts/rcpt_apple_01/file": {
          body: SAMPLE_PDF,
          headers: { "content-type": "application/pdf" },
        },
      },
    });

    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.bankLineCount).toBe(2);

    const lines = report.batches[0]?.lines;
    expect(lines).toHaveLength(2);
    const charge = lines?.[0];
    const refund = lines?.[1];
    expect(charge?.kind).toBe("bankLine");
    if (charge?.kind === "bankLine") {
      expect(charge.providerId).toBe("tx_apple_01");
      expect(charge.postedOn).toBe("2026-11-18");
      expect(charge.amount).toBe("-2181.91");
      expect(charge.counterparty).toBe("Apple Store");
      expect(charge.memo).toContain("iPhone Pro for business testing");
      expect(charge.memo).toContain("iPhone 17 Pro $2099.00");
      expect(charge.attachments).toHaveLength(1);
      expect(charge.attachments?.[0]?.filename).toBe("2026-11-18-apple-store-receipt.pdf");
      expect(charge.attachments?.[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    if (refund?.kind === "bankLine") {
      expect(refund.providerId).toBe("tx_refund_02");
      expect(refund.amount).toBe("25.00");
    }
  });

  test("exchanges OAuth 2.0 client_id:client_secret via POST /developer/v1/token and gracefully handles 403 on optional scopes", async () => {
    let sawTokenExchange = false;
    const report = await testPlugin(rampPlugin, {
      auth: { apiKey: "ramp_client_123:ramp_secret_xyz" },
      config: { includeReceipts: true },
      routes: {
        "POST https://api.ramp.com/developer/v1/token": (req) => {
          sawTokenExchange = req.headers.get("authorization")?.startsWith("Basic ") ?? false;
          return {
            body: { access_token: "ramp_bearer_token_999", token_type: "Bearer", expires_in: 3600 },
          };
        },
        "GET https://api.ramp.com/developer/v1/business": {
          status: 403,
          body: { error: "forbidden" },
        },
        "GET https://api.ramp.com/developer/v1/transactions?state=CLEARED&page_size=100": {
          body: {
            page: { next: null },
            data: [
              {
                id: "tx_cloud_01",
                amount: 19.0,
                currency_code: "USD",
                merchant_name: "Cloudflare",
                state: "CLEARED",
                user_transaction_time: "2026-11-10T08:00:00Z",
              },
            ],
          },
        },
        "GET https://api.ramp.com/developer/v1/receipts?include_ocr_data=true&page_size=100": {
          status: 403,
          body: { error: "receipts scope omitted" },
        },
      },
    });

    expect(sawTokenExchange).toBe(true);
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.bankLineCount).toBe(1);
    const line = report.batches[0]?.lines[0];
    expect(line?.accountKey).toBe("ramp:default:card:usd");
  });

  test("falls back to structured OCR JSON attachment when receipt binary URL is hosted outside api.ramp.com", async () => {
    const report = await testPlugin(rampPlugin, {
      config: { includeReceipts: true },
      routes: {
        "GET https://api.ramp.com/developer/v1/business": { body: { id: "biz_cdn" } },
        "GET https://api.ramp.com/developer/v1/transactions?state=CLEARED&page_size=100": {
          body: {
            page: { next: null },
            data: [
              {
                id: "tx_cdn_1",
                amount: 65.0,
                currency_code: "USD",
                merchant_name: "GitHub",
                state: "CLEARED",
                user_transaction_time: "2026-11-12T08:00:00Z",
              },
            ],
          },
        },
        "GET https://api.ramp.com/developer/v1/receipts?include_ocr_data=true&page_size=100": {
          body: {
            page: { next: null },
            data: [
              {
                id: "rcpt_cdn_1",
                transaction_id: "tx_cdn_1",
                receipt_url: "https://storage.googleapis.com/signed-bucket/rcpt.pdf",
                ocr_data: {
                  merchant_name: "GitHub Inc.",
                  total: "65.00",
                },
              },
            ],
          },
        },
      },
    });

    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    const line = report.batches[0]?.lines[0];
    expect(line?.kind).toBe("bankLine");
    if (line?.kind === "bankLine") {
      expect(line.attachments).toHaveLength(1);
      expect(line.attachments?.[0]?.filename).toBe("2026-11-12-github-receipt.json");
      expect(line.attachments?.[0]?.summary).toContain("GitHub Inc.");
    }
  });

  test("emits pending Ramp authorizations separately with replacePending=true without creating settled lines", async () => {
    const report = await testPlugin(rampPlugin, {
      config: { includeReceipts: false },
      routes: {
        "GET https://api.ramp.com/developer/v1/business": { body: { id: "biz_pending" } },
        "GET https://api.ramp.com/developer/v1/transactions?state=CLEARED&page_size=100": {
          body: { page: { next: null }, data: [] },
        },
        "GET https://api.ramp.com/developer/v1/transactions?state=PENDING&page_size=100": {
          body: {
            page: { next: null },
            data: [
              {
                id: "tx_auth_1",
                amount: 96.82,
                currency_code: "USD",
                merchant_name: "Google One",
                merchant_descriptor: "GOOGLE *Google One",
                state: "PENDING",
                user_transaction_time: "2026-11-29T18:10:00Z",
              },
            ],
          },
        },
      },
    });

    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.bankLineCount).toBe(0);
    expect(report.summary.pendingLineCount).toBe(1);
    expect(report.batches[0]?.replacePending).toBe(true);
    expect(report.batches[0]?.pendingLines).toEqual([
      {
        accountKey: "ramp:biz_pending:card:usd",
        providerId: "tx_auth_1",
        date: "2026-11-29",
        amount: "-96.82",
        currency: "USD",
        description: "GOOGLE *Google One",
        counterparty: "Google One",
      },
    ]);
    expect(report.preview).toContain("[PENDING] Google One [tx_auth_1]");
  });

  test("emits empty replacePending batch when all pending authorizations have cleared or expired", async () => {
    const report = await testPlugin(rampPlugin, {
      config: { includeReceipts: false },
      routes: {
        "GET https://api.ramp.com/developer/v1/business": { body: { id: "biz_empty_pending" } },
        "GET https://api.ramp.com/developer/v1/transactions?state=CLEARED&page_size=100": {
          body: { page: { next: null }, data: [] },
        },
        "GET https://api.ramp.com/developer/v1/transactions?state=PENDING&page_size=100": {
          body: { page: { next: null }, data: [] },
        },
      },
    });

    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.batches).toHaveLength(1);
    expect(report.batches[0]?.lines).toEqual([]);
    expect(report.batches[0]?.pendingLines).toEqual([]);
    expect(report.batches[0]?.replacePending).toBe(true);
  });
});
