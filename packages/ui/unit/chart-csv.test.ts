import { describe, expect, test } from "bun:test";
import { chartCsv } from "../src/chart/chart-csv";

describe("chartCsv", () => {
  test("sorts by code, formats active and closed accounts, and neutralizes spreadsheet formulas", () => {
    const file = chartCsv([
      {
        code: "6100",
        name: '=HYPERLINK("https://evil.test","Click")',
        role: "expense",
        parentCode: "6000",
        openedOn: "2026-01-01",
        closedOn: "2026-03-31",
        balance: "0.00",
        tags: { taxLine: "scheduleC.line18" },
      },
      {
        code: "1000",
        name: "Operating cash",
        role: "asset",
        parentCode: null,
        openedOn: "2026-01-01",
        closedOn: null,
        balance: "-42.50",
        tags: { cashFlowClass: "cash", roleKey: "cash.operating" },
      },
    ]);

    expect(file.filename).toBe("chart-of-accounts.csv");
    expect(file.mediaType).toBe("text/csv; charset=utf-8");
    const lines = file.content.split("\r\n");
    expect(lines).toEqual([
      "Code,Name,Type,Parent code,Status,Balance,Opened on,Closed on,Cash flow,Tax line,Role",
      "1000,Operating cash,asset,,Active,-42.50,2026-01-01,,cash,,cash.operating",
      '6100,"\'=HYPERLINK(""https://evil.test"",""Click"")",expense,6000,Closed,0.00,2026-01-01,2026-03-31,,scheduleC.line18,',
      "",
    ]);
  });

  test("rejects malformed balance strings", () => {
    expect(() =>
      chartCsv([
        {
          code: "1000",
          name: "Cash",
          role: "asset",
          parentCode: null,
          openedOn: "2026-01-01",
          closedOn: null,
          balance: "=1+1",
        },
      ]),
    ).toThrow(/money cell/);
  });
});
