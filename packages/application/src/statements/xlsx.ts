import { inflateRawSync } from "node:zlib";
import type { CsvRecord, CsvTable } from "./csv.ts";
import { MAX_RECORDS } from "./csv.ts";
import { decodeText } from "./text.ts";

/** An Excel workbook (.xlsx) read as the table its first sheet holds, in the records the CSV reader makes, so
 * that every reader of a CSV reads a workbook the same way. Xero's reports export as Excel and never as CSV,
 * and a person saves a spreadsheet as .xlsx without thinking; a reader that refused it would be a wall.
 *
 * A workbook is a zip of XML parts. Only the parts a table needs are read: one worksheet (with a look at the
 * others, so that what they hold is not left out unsaid), the shared strings and the cell styles (to know a
 * number that is a date). Each part is bounded, nothing is executed,
 * and a workbook that is not one of these (a zip of something else, a broken file) reads as no table. */

/** The bytes begin like a zip: what a workbook, and nothing a CSV, begins with. */
export const isZip = (bytes: Uint8Array): boolean =>
  bytes.length > 30 &&
  bytes[0] === 0x50 &&
  bytes[1] === 0x4b &&
  bytes[2] === 0x03 &&
  bytes[3] === 0x04;

/** A part of a workbook may hold this much once unpacked; a sheet of sixty thousand rows is a few megabytes. */
const MAX_PART_BYTES = 96 * 1024 * 1024;
const MAX_ENTRIES = 2000;

const SIGNATURE_END = 0x06054b50;
const SIGNATURE_CENTRAL = 0x02014b50;
const SIGNATURE_LOCAL = 0x04034b50;

interface Entry {
  readonly method: number;
  readonly compressed: number;
  readonly size: number;
  readonly offset: number;
}

/** Where each file of the zip is, from the central directory at its end (the record a zip keeps of itself). */
function entries(bytes: Uint8Array): Map<string, Entry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65535); at -= 1)
    if (view.getUint32(at, true) === SIGNATURE_END) {
      end = at;
      break;
    }
  if (end < 0) throw new Error("not a zip");
  const count = view.getUint16(end + 10, true);
  const directory = view.getUint32(end + 16, true);
  const found = new Map<string, Entry>();
  let at = directory;
  const decoder = new TextDecoder();
  for (let index = 0; index < Math.min(count, MAX_ENTRIES); index += 1) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== SIGNATURE_CENTRAL) break;
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const offset = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    found.set(name, { method, compressed, size, offset });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return found;
}

/** One file of the zip, unpacked. */
function unpack(bytes: Uint8Array, entry: Entry): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const at = entry.offset;
  if (at + 30 > bytes.length || view.getUint32(at, true) !== SIGNATURE_LOCAL)
    throw new Error("zip entry out of place");
  if (entry.size > MAX_PART_BYTES) throw new Error("zip entry too large");
  const nameLength = view.getUint16(at + 26, true);
  const extraLength = view.getUint16(at + 28, true);
  const start = at + 30 + nameLength + extraLength;
  const packed = bytes.subarray(start, start + entry.compressed);
  if (entry.method === 0) return packed;
  if (entry.method === 8)
    return new Uint8Array(inflateRawSync(packed, { maxOutputLength: MAX_PART_BYTES }));
  throw new Error("zip method not supported");
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (whole, body: string) => {
    if (body.startsWith("#x")) return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
    if (body.startsWith("#")) return String.fromCodePoint(Number(body.slice(1)));
    return ENTITIES[body] ?? whole;
  });
}

/** The text of every `<t>` inside an element: a shared string is one `<t>` or several runs of them. */
function textOf(xml: string): string {
  let out = "";
  for (const match of xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g))
    out += decodeEntities(match[1] ?? "");
  return out;
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return match ? decodeEntities(match[1] ?? "") : null;
}

/** The strings the sheets share, by index. */
function sharedStrings(xml: string | null): string[] {
  if (xml === null) return [];
  const out: string[] = [];
  for (const match of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g))
    out.push(textOf(match[1] ?? ""));
  return out;
}

/** Excel's own date formats, by number; a custom format is a date when it writes days, months or years. */
const BUILTIN_DATE_FORMATS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51,
  52, 53, 54, 55, 56, 57, 58,
]);

/** For each cell style, whether a number in it is a date. */
function dateStyles(xml: string | null): boolean[] {
  if (xml === null) return [];
  const custom = new Map<number, boolean>();
  for (const match of xml.matchAll(/<numFmt\b([^>]*)\/?>/g)) {
    const tag = match[1] ?? "";
    const id = Number(attribute(tag, "numFmtId"));
    const code = (attribute(tag, "formatCode") ?? "")
      .replace(/"[^"]*"/g, "")
      .replace(/\[[^\]]*\]/g, "")
      .replace(/\\./g, "");
    custom.set(id, /[dmyh]/i.test(code) && !/General/i.test(code));
  }
  const block = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? "";
  const out: boolean[] = [];
  for (const match of block.matchAll(/<xf\b([^>]*)\/?>/g)) {
    const id = Number(attribute(match[1] ?? "", "numFmtId") ?? "0");
    out.push(BUILTIN_DATE_FORMATS.has(id) || custom.get(id) === true);
  }
  return out;
}

/** A serial day of Excel's calendar as `YYYY-MM-DD`. */
function dateOfSerial(serial: number, from1904: boolean): string {
  const epoch = from1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const day = new Date(epoch + Math.floor(serial) * 86_400_000);
  return `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, "0")}-${String(day.getUTCDate()).padStart(2, "0")}`;
}

/** A number as a spreadsheet shows it: whole when it is whole, otherwise without the noise of floating point. */
function numberText(raw: string): string {
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toPrecision(12)));
}

/** The column of a cell reference ("BC12" is column 55), zero-based. */
function columnOf(reference: string): number {
  let column = 0;
  for (const letter of reference) {
    if (letter < "A" || letter > "Z") break;
    column = column * 26 + (letter.charCodeAt(0) - 64);
  }
  return column - 1;
}

interface SheetPart {
  /** The name on its tab; empty when the workbook does not say. */
  readonly name: string;
  readonly part: string;
}

/** The worksheets a person sees, in the order of their tabs, from the workbook and its relationships, or the usual
 * places when it names none. */
function visibleSheets(
  parts: Map<string, Entry>,
  read: (name: string) => string | null,
): SheetPart[] {
  const targets = new Map<string, string>();
  for (const match of (read("xl/_rels/workbook.xml.rels") ?? "").matchAll(
    /<Relationship\b([^>]*)\/?>/g,
  )) {
    const tag = match[1] ?? "";
    const target = (attribute(tag, "Target") ?? "").replace(/^\/?(xl\/)?/, "");
    targets.set(attribute(tag, "Id") ?? "", `xl/${target}`);
  }
  const named: SheetPart[] = [];
  const hidden: SheetPart[] = [];
  for (const match of (read("xl/workbook.xml") ?? "").matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const tag = match[1] ?? "";
    const part = targets.get(attribute(tag, "r:id") ?? "");
    if (part === undefined || !parts.has(part)) continue;
    const list = /hidden/i.test(attribute(tag, "state") ?? "") ? hidden : named;
    list.push({ name: attribute(tag, "name") ?? "", part });
  }
  if (named.length > 0) return named;
  if (hidden.length > 0) return hidden;
  const usual = [...parts.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name));
  usual.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (usual[0] === undefined) throw new Error("no worksheet");
  return usual.map((part) => ({ name: "", part }));
}

/** Exact decimal addition (scaled to 4 fractional digits) for simple `SUM(A1:A99)` or `SUBTOTAL(9, A1:A99)`
 * total cells whose cached `<v>` Xero leaves as `0` with `ca="1"`. Never executes arbitrary formulas. */
function evaluateSimpleSum(formula: string, records: readonly CsvRecord[]): string | null {
  const match =
    /^\s*(?:SUM\(|SUBTOTAL\(\s*9\s*,)\s*\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)\s*\)\s*$/i.exec(
      formula,
    );
  if (!match) return null;
  const startCol = columnOf((match[1] as string).toUpperCase());
  const startRow = Number(match[2]);
  const endCol = columnOf((match[3] as string).toUpperCase());
  const endRow = Number(match[4]);
  if (startCol < 0 || endCol < startCol || startRow < 1 || endRow < startRow) return null;
  let total = 0n;
  let found = 0;
  for (let r = startRow; r <= endRow; r += 1) {
    const rec = records[r - 1];
    if (!rec) continue;
    for (let c = startCol; c <= endCol; c += 1) {
      const raw = (rec.fields[c] ?? "").trim();
      if (raw === "") continue;
      const num = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(raw);
      if (!num) continue;
      const sign = num[1] === "-" ? -1n : 1n;
      const whole = BigInt(num[2] as string);
      const frac = (num[3] ?? "").slice(0, 4).padEnd(4, "0");
      total += sign * (whole * 10000n + BigInt(frac));
      found += 1;
    }
  }
  if (found === 0) return null;
  const negative = total < 0n;
  const abs = negative ? -total : total;
  const whole = abs / 10000n;
  const frac = (abs % 10000n).toString().padStart(4, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${frac === "" ? "" : `.${frac}`}`;
}

/** The table of the workbook's chosen sheet (first sheet by default). Throws when the bytes are not a workbook. */
export function sheetTable(
  bytes: Uint8Array,
  options?: { readonly preferSheet?: RegExp },
): CsvTable {
  return readWorkbook(bytes, options).table;
}

/** Other sheets are read this far: enough to know whether they hold the same kind of thing. */
const LOOK_ROWS = 200;
const LOOK_SHEETS = 60;

export interface WorkbookRead {
  /** The name on the tab of the sheet that was read. */
  readonly name: string;
  readonly table: CsvTable;
  /** The other sheets a person sees, in order, as far as the first rows of each. Nothing of them is in `table`, so
   * whoever reads a workbook looks here and says what was left out. */
  readonly others: readonly { readonly name: string; readonly table: CsvTable }[];
}

/** Whether a table lists dated amounts, as a statement does: some row has a date in one cell and money in another. */
export function listsDatedAmounts(table: CsvTable): boolean {
  return table.records.some((record) => {
    const dated = record.fields.findIndex((field) =>
      /^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})(?:\s|T|$)/.test(field),
    );
    return (
      dated >= 0 &&
      record.fields.some(
        (field, at) => at !== dated && /^[-+(]?\s*\$?\s*[\d,]+(?:\.\d+)?\s*\)?$/.test(field),
      )
    );
  });
}

/** Read a workbook: the chosen sheet whole, and a look at the others. Throws when the bytes are not a workbook. */
export function readWorkbook(
  bytes: Uint8Array,
  options?: { readonly preferSheet?: RegExp },
): WorkbookRead {
  const parts = entries(bytes);
  const decoder = new TextDecoder();
  const read = (name: string): string | null => {
    const entry = parts.get(name);
    return entry ? decoder.decode(unpack(bytes, entry)) : null;
  };
  const sheets = visibleSheets(parts, read);
  const preferred = options?.preferSheet;
  const chosen =
    (preferred ? sheets.find((sheet) => preferred.test(sheet.name)) : undefined) ??
    (sheets[0] as SheetPart);
  const strings = sharedStrings(read("xl/sharedStrings.xml"));
  const dated = dateStyles(read("xl/styles.xml"));
  const from1904 = /<workbookPr\b[^>]*\sdate1904="(1|true)"/.test(read("xl/workbook.xml") ?? "");
  const book = { strings, dated, from1904 };
  return {
    name: chosen.name,
    table: tableOf(read(chosen.part), book, MAX_RECORDS),
    others: sheets
      .filter((sheet) => sheet !== chosen)
      .slice(0, LOOK_SHEETS)
      .map((sheet) => ({ name: sheet.name, table: tableOf(read(sheet.part), book, LOOK_ROWS) })),
  };
}

/** The rows of one worksheet, up to `most` of them. */
function tableOf(
  sheet: string | null,
  book: {
    readonly strings: readonly string[];
    readonly dated: readonly boolean[];
    readonly from1904: boolean;
  },
  most: number,
): CsvTable {
  if (sheet === null) throw new Error("no worksheet");
  const { strings, dated, from1904 } = book;
  const records: CsvRecord[] = [];
  let truncated = false;
  let number = 0;
  for (const row of sheet.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    if (records.length >= most) {
      truncated = true;
      break;
    }
    // Rows a sheet leaves out are blank rows: they keep their numbers, as a spreadsheet shows them.
    const at = Number(attribute(row[1] ?? "", "r") ?? number + 1);
    while (number + 1 < at && records.length < most) {
      number += 1;
      records.push({ number, fields: [], start: 0, end: 0, quoteProblem: false });
    }
    number = at;
    const fields: string[] = [];
    for (const cell of (row[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = cell[1] ?? "";
      const inner = cell[2] ?? "";
      const refAttr = attribute(tag, "r");
      const column = refAttr ? columnOf(refAttr) : fields.length;
      if (column < 0) continue;
      const type = attribute(tag, "t");
      const value = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "";
      const formulaMatch = /<f\b([^>]*)>([\s\S]*?)<\/f>/.exec(inner);
      let text: string;
      if (type === "s") text = strings[Number(value)] ?? "";
      else if (type === "inlineStr") text = textOf(inner);
      else if (type === "str" || type === "e" || type === "d") text = decodeEntities(value);
      else if (type === "b") text = value === "1" ? "TRUE" : "FALSE";
      else if (
        formulaMatch &&
        (value === "" || value === "0" || attribute(formulaMatch[1] ?? "", "ca") === "1")
      ) {
        const computed = evaluateSimpleSum(decodeEntities(formulaMatch[2] ?? ""), records);
        if (computed !== null) text = computed;
        else if (value === "") text = "";
        else {
          const style = Number(attribute(tag, "s") ?? "-1");
          text = dated[style] === true ? dateOfSerial(Number(value), from1904) : numberText(value);
        }
      } else if (value === "") text = "";
      else {
        const style = Number(attribute(tag, "s") ?? "-1");
        text = dated[style] === true ? dateOfSerial(Number(value), from1904) : numberText(value);
      }
      while (fields.length < column) fields.push("");
      fields[column] = text.trim();
    }
    records.push({ number, fields, start: 0, end: 0, quoteProblem: false });
  }
  return { delimiter: ",", records, truncated, fieldsCut: 0 };
}

/** Escape one cell as RFC 4180 CSV so every text-based table reader can read a workbook identically. */
function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** Serialize a parsed table into RFC 4180 CSV text, preserving blank rows so row numbers match. */
export function tableToCsv(table: CsvTable): string {
  return table.records.map((record) => record.fields.map(csvCell).join(",")).join("\n");
}

/** Decode uploaded spreadsheet bytes (Excel `.xlsx` or delimited text) into CSV text. */
export function decodeSpreadsheetText(bytes: Uint8Array): {
  readonly text: string;
  readonly workbook: boolean;
} {
  if (isZip(bytes)) {
    const table = sheetTable(bytes);
    return { text: tableToCsv(table), workbook: true };
  }
  return { text: decodeText(bytes).text, workbook: false };
}
