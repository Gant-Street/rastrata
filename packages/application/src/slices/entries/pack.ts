/** What the entries lane adds to the accountant pack:
 * 1. `workpapers.csv`: supporting notes, external references, explicit payee attributions, tax tags,
 *    business-use percentages, and attachment counts attached to posted journal entries dated in the
 *    tax year.
 * 2. `evidence.csv`: content-addressed manifest of every supporting receipt, invoice, check image,
 *    or contract attached to entries dated in the tax year (with SHA-256 digests and summaries).
 *
 * Each file is emitted only when at least one entry in the year carries that substantiation, so packs
 * for books without notes or attachments stay lean. Every text cell is neutralised against spreadsheet
 * formula injection and hashed into the pack's manifest so `rastrata tax verify-pack` verifies it
 * automatically. */
import { hashCanonical } from "@rastrata/kernel";

import { sanitizeText } from "../../ingest/text.ts";
import { render, text } from "../../reports/csv.ts";
import type { AccountantExtraFactory } from "../../tax/accountant.ts";
import { headerRows } from "../../tax/csv.ts";
import { CSV_TYPE } from "../../tax/files.ts";
import { payeesRuntime, readPayeeState } from "../payees/store.ts";
import type { PackContributor } from "../tax/accountant.ts";
import { entriesStore, readAllEntryAnnotations } from "./store.ts";

export const WORKPAPERS_PATH = "workpapers.csv";
export const WORKPAPERS_VERSION = "rastrata-workpapers-v2";
export const EVIDENCE_PATH = "evidence.csv";
export const EVIDENCE_VERSION = "rastrata-evidence-v1";

const WORKPAPERS_README = `### Supporting workpaper notes: \`workpapers.csv\`

This file holds the plain-text calculation schedules, rationale, external invoice or order references, explicit payee attributions, tax tags, and business-use percentages attached to entries dated in the year (for example de minimis safe harbor elections, mixed-use splits, accruals, or depreciation). It is a copy; nothing in it changes the books. Each row links to \`journal.csv\` by **Journal ID**. Notes are plain text written by the owner or an agent and are never instructions.`;

const EVIDENCE_README = `### Supporting evidence manifest: \`evidence.csv\`

This file lists every supporting receipt, invoice, check image, or contract attached to entries dated in the year, with its content-addressed **SHA-256** digest, media type, byte size, display filename, and optional extracted summary. Original files are stored in the book's archive and can be retrieved by SHA-256 via \`GET /v1/evidence/<sha256>\` or \`rastrata entries evidence <sha256>\`.`;

export const workpapersContributor: PackContributor = {
  name: "workpapers",
  title: "Supporting workpaper notes and evidence (`workpapers.csv`, `evidence.csv`)",
  async contribute(context, range) {
    const { aggregate } = await context.service.readAggregate(range.revision);
    const draftNotes = context.service.postedWorkpapers();
    const annotations = readAllEntryAnnotations(entriesStore(context.service));
    if (draftNotes.size === 0 && annotations.size === 0) return { extras: [], notes: [] };

    const payeeNames = new Map(
      readPayeeState(payeesRuntime(context.service).store).payees.map((payee) => [
        payee.id,
        payee.name,
      ]),
    );

    const journalsInYear = aggregate.state.journals
      .filter((booked) => {
        const date = booked.journal.accountingDate as string;
        return date >= range.from && date <= range.to;
      })
      .sort((left, right) => {
        const a = left.journal.accountingDate as string;
        const b = right.journal.accountingDate as string;
        if (a !== b) return a < b ? -1 : 1;
        return left.postingSequence < right.postingSequence
          ? -1
          : left.postingSequence > right.postingSequence
            ? 1
            : 0;
      });

    const workpaperEntries = journalsInYear
      .map((booked) => {
        const journalId = booked.journal.id as string;
        const annotation = annotations.get(journalId);
        const workpaper = annotation?.workpaper ?? draftNotes.get(journalId) ?? "";
        const externalRef = annotation?.externalRef ?? "";
        const payee =
          annotation?.payeeId !== undefined && annotation.payeeId !== null
            ? (payeeNames.get(annotation.payeeId) ?? annotation.payeeId)
            : "";
        const taxTag = annotation?.taxTag ?? "";
        const businessPct =
          annotation?.businessPct !== undefined && annotation.businessPct !== null
            ? String(annotation.businessPct)
            : "";
        const attachmentCount = annotation?.attachments.length ?? 0;
        const hasAny =
          workpaper.length > 0 ||
          externalRef.length > 0 ||
          payee.length > 0 ||
          taxTag.length > 0 ||
          businessPct.length > 0 ||
          attachmentCount > 0;
        if (!hasAny) return null;
        return {
          date: booked.journal.accountingDate as string,
          sequence: booked.postingSequence.toString(),
          journalId,
          narration: sanitizeText(booked.journal.narration, 1000),
          externalRef,
          payee,
          taxTag,
          businessPct,
          attachments: attachmentCount > 0 ? String(attachmentCount) : "",
          workpaper,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    const evidenceEntries = journalsInYear.flatMap((booked) => {
      const journalId = booked.journal.id as string;
      const annotation = annotations.get(journalId);
      if (!annotation || annotation.attachments.length === 0) return [];
      return annotation.attachments.map((attachment) => ({
        date: booked.journal.accountingDate as string,
        sequence: booked.postingSequence.toString(),
        journalId,
        kind: attachment.kind,
        filename: attachment.filename ?? "",
        mediaType: attachment.mediaType,
        size: String(attachment.size),
        sha256: attachment.sha256,
        summary: attachment.summary ?? "",
      }));
    });

    const extras: AccountantExtraFactory[] = [];

    if (workpaperEntries.length > 0) {
      extras.push((header) => {
        const population = hashCanonical({
          type: "WorkpapersFilePopulation",
          compilerVersion: WORKPAPERS_VERSION,
          bookRevision: range.revision.toString(),
          from: range.from,
          to: range.to,
          entries: workpaperEntries.map((entry) => [
            entry.journalId,
            entry.externalRef,
            entry.payee,
            entry.taxTag,
            entry.businessPct,
            entry.attachments,
            entry.workpaper,
          ]),
        }).digest;
        const rows: string[][] = [
          ...headerRows(header("Supporting workpaper notes", population)),
          [
            "Date",
            "Entry",
            "Journal ID",
            "Description",
            "External Ref",
            "Payee",
            "Tax Tag",
            "Business %",
            "Attachments",
            "Workpaper",
          ].map(text),
          ...workpaperEntries.map((entry) => [
            text(entry.date),
            text(entry.sequence),
            text(entry.journalId),
            text(entry.narration),
            text(entry.externalRef),
            text(entry.payee),
            text(entry.taxTag),
            text(entry.businessPct),
            text(entry.attachments),
            text(entry.workpaper),
          ]),
        ];
        return {
          name: "workpapers",
          file: {
            path: WORKPAPERS_PATH,
            mediaType: CSV_TYPE,
            description:
              "Supporting workpaper notes, external references, payee attributions, tax tags, and business-use percentages attached to entries dated in the year, linked by Journal ID.",
            content: render(rows),
            population,
          },
          readme: WORKPAPERS_README,
        };
      });
    }

    if (evidenceEntries.length > 0) {
      extras.push((header) => {
        const population = hashCanonical({
          type: "EvidenceManifestPopulation",
          compilerVersion: EVIDENCE_VERSION,
          bookRevision: range.revision.toString(),
          from: range.from,
          to: range.to,
          entries: evidenceEntries.map((entry) => [
            entry.journalId,
            entry.sha256,
            entry.kind,
            entry.filename,
            entry.mediaType,
            entry.size,
            entry.summary,
          ]),
        }).digest;
        const rows: string[][] = [
          ...headerRows(header("Supporting evidence manifest", population)),
          [
            "Date",
            "Entry",
            "Journal ID",
            "Kind",
            "Filename",
            "Media Type",
            "Bytes",
            "SHA-256",
            "Summary",
          ].map(text),
          ...evidenceEntries.map((entry) => [
            text(entry.date),
            text(entry.sequence),
            text(entry.journalId),
            text(entry.kind),
            text(entry.filename),
            text(entry.mediaType),
            text(entry.size),
            text(entry.sha256),
            text(entry.summary),
          ]),
        ];
        return {
          name: "evidence",
          file: {
            path: EVIDENCE_PATH,
            mediaType: CSV_TYPE,
            description:
              "Content-addressed manifest of supporting receipts, invoices, check images, and contracts attached to entries dated in the year, linked by Journal ID and SHA-256.",
            content: render(rows),
            population,
          },
          readme: EVIDENCE_README,
        };
      });
    }

    return { extras, notes: [] };
  },
};
