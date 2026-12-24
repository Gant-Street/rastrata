import { describe, expect, test } from "bun:test";
import {
  formatEvidenceDisplay,
  formatReceiptOcrJson,
  isOpaqueProviderReference,
  parseConnectorMemo,
} from "../src/accounting/evidence-display";

const SHA = "a".repeat(64);

describe("formatEvidenceDisplay", () => {
  test("turns legacy Ramp UUID filenames into a clean merchant receipt label and dated download name", () => {
    const out = formatEvidenceDisplay(
      {
        sha256: SHA,
        kind: "receipt",
        filename: "ramp-receipt-0f1e2d3c-4b5a-4697-8877-665544332211.pdf",
      },
      { merchant: "Oakline Office", date: "2026-11-18" },
    );
    expect(out).toEqual({
      label: "Oakline Office receipt",
      format: "PDF",
      downloadName: "2026-11-18-oakline-office-receipt.pdf",
    });
  });

  test("prettifies dated connector filenames when merchant context is present while keeping clean download name", () => {
    const out = formatEvidenceDisplay(
      {
        sha256: SHA,
        kind: "receipt",
        filename: "2026-11-18-oakline-office-receipt.pdf",
      },
      { merchant: "Oakline Office", date: "2026-11-18" },
    );
    expect(out).toEqual({
      label: "Oakline Office receipt",
      format: "PDF",
      downloadName: "2026-11-18-oakline-office-receipt.pdf",
    });
  });

  test("preserves human-uploaded filenames verbatim", () => {
    const out = formatEvidenceDisplay(
      {
        sha256: SHA,
        kind: "invoice",
        filename: "INV-2026-042.pdf",
      },
      { merchant: "Acme Corp", date: "2026-11-10" },
    );
    expect(out).toEqual({
      label: "INV-2026-042.pdf",
      format: "PDF",
      downloadName: "INV-2026-042.pdf",
    });
  });

  test("falls back cleanly when filename is absent", () => {
    const out = formatEvidenceDisplay({
      sha256: SHA,
      kind: "receipt",
      filename: null,
      mediaType: "image/jpeg",
    });
    expect(out.label).toBe("Receipt");
    expect(out.format).toBe("JPG");
    expect(out.downloadName).toBe("receipt.jpg");
  });
});

describe("parseConnectorMemo", () => {
  test("separates user memo, cardholder, and Ramp category into structured fields", () => {
    const parsed = parseConnectorMemo(
      "Standing Desk\nCardholder: Dana Reyes | Ramp category: Electronics",
    );
    expect(parsed).toEqual({
      note: "Standing Desk",
      cardholder: "Dana Reyes",
      category: "Electronics",
      ocr: null,
    });
  });

  test("omits empty note when only cardholder metadata is present", () => {
    const parsed = parseConnectorMemo("Cardholder: Dana Reyes | Ramp category: SaaS / Software");
    expect(parsed).toEqual({
      note: null,
      cardholder: "Dana Reyes",
      category: "SaaS / Software",
      ocr: null,
    });
  });

  test("preserves ordinary multi-line notes and extracts Receipt OCR lines", () => {
    const parsed = parseConnectorMemo(
      "Quarterly server bill\nApproved by CFO\nReceipt OCR: Cloudflare; Total $79.50",
    );
    expect(parsed).toEqual({
      note: "Quarterly server bill\nApproved by CFO",
      cardholder: null,
      category: null,
      ocr: "Cloudflare; Total $79.50",
    });
  });
});

describe("isOpaqueProviderReference", () => {
  test("hides raw UUIDs, ingest URIs, and duplicate providerIds while keeping real human references", () => {
    expect(isOpaqueProviderReference("5b1c2d3e-4f50-4a61-8b72-9c83ad94be05")).toBe(true);
    expect(isOpaqueProviderReference("ingest:bt_123:4")).toBe(true);
    expect(isOpaqueProviderReference("tx_e2e_1", "tx_e2e_1")).toBe(true);
    expect(isOpaqueProviderReference("Check #1042", "tx_1")).toBe(false);
    expect(isOpaqueProviderReference("INV-2026-08", "tx_2")).toBe(false);
  });
});

describe("formatReceiptOcrJson", () => {
  test("formats Ramp OCR receipt JSON into clean human lines without raw IDs or JSON syntax", () => {
    const raw = JSON.stringify({
      receiptId: "rcpt_12345",
      transactionId: "5b1c2d3e-4f50-4a61-8b72-9c83ad94be05",
      ocr: {
        merchant_name: "Oakline Office",
        receipt_date: "2026-11-18",
        line_items: [
          { name: "Oak Standing Desk", quantity: 2, total_price: "2000.00" },
          { description: "AppleCare+", quantity: 1, total_price: "181.91" },
        ],
        subtotal: "2000.00",
        tax: "181.91",
        total: "1849.37",
      },
    });
    const formatted = formatReceiptOcrJson(raw);
    expect(formatted).toBe(
      [
        "Oakline Office",
        "Date: 2026-11-18",
        "",
        "2× Oak Standing Desk — $2000.00",
        "AppleCare+ — $181.91",
        "",
        "Subtotal: $2000.00",
        "Tax: $181.91",
        "Total: $1849.37",
      ].join("\n"),
    );
    expect(formatted).not.toContain("rcpt_12345");
    expect(formatted).not.toContain("5b1c2d3e");
    expect(formatted).not.toContain("{");
  });

  test("returns null for unrecognized or malformed JSON so raw API data is never dumped", () => {
    expect(formatReceiptOcrJson(JSON.stringify({ id: "abc", state: "CLEARED" }))).toBeNull();
    expect(formatReceiptOcrJson("not json")).toBeNull();
  });
});
