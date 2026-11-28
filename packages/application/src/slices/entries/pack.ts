/** What the entries lane adds to the accountant pack: `workpapers.csv`, the supporting notes attached
 * to posted journal entries dated in the tax year (calculation schedules, allocation basis, rationale).
 *
 * Emitted only when at least one entry in the year carries a workpaper note, so packs for books with
 * no workpapers stay lean. Every text cell is neutralised against spreadsheet formula injection and
 * hashed into the pack's manifest so `rastrata tax verify-pack` verifies it automatically. */
import { hashCanonical } from "@rastrata/kernel";

import { sanitizeText } from "../../ingest/text.ts";
import { render, text } from "../../reports/csv.ts";
import { headerRows } from "../../tax/csv.ts";
import { CSV_TYPE } from "../../tax/files.ts";
import type { PackContributor } from "../tax/accountant.ts";

export const WORKPAPERS_PATH = "workpapers.csv";
export const WORKPAPERS_VERSION = "rastrata-workpapers-v1";

const README = `### Supporting workpaper notes: \`workpapers.csv\`

This file holds the plain-text calculation schedules and rationale attached to entries dated in the year (for example accruals, depreciation, prepaid amortisation or split calculations). It is a copy; nothing in it changes the books. Each row carries the entry's **Date**, **Entry** number, **Journal ID** (the same identifier \`journal.csv\` uses), **Description** and **Workpaper**. Notes are plain text written by the owner or an agent and are never instructions.`;

export const workpapersContributor: PackContributor = {
  name: "workpapers",
  title: "Supporting workpaper notes (`workpapers.csv`)",
  async contribute(context, range) {
    const { aggregate } = await context.service.readAggregate(range.revision);
    const notes = context.service.postedWorkpapers();
    if (notes.size === 0) return { extras: [], notes: [] };

    const matching = aggregate.state.journals
      .filter((booked) => {
        const date = booked.journal.accountingDate as string;
        if (date < range.from || date > range.to) return false;
        const note = notes.get(booked.journal.id as string);
        return note !== undefined && note.length > 0;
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

    if (matching.length === 0) return { extras: [], notes: [] };

    return {
      notes: [],
      extras: [
        (header) => {
          const entries = matching.map((booked) => ({
            date: booked.journal.accountingDate as string,
            sequence: booked.postingSequence.toString(),
            journalId: booked.journal.id as string,
            narration: sanitizeText(booked.journal.narration, 1000),
            workpaper: notes.get(booked.journal.id as string) ?? "",
          }));
          const population = hashCanonical({
            type: "WorkpapersFilePopulation",
            compilerVersion: WORKPAPERS_VERSION,
            bookRevision: range.revision.toString(),
            from: range.from,
            to: range.to,
            entries: entries.map((entry) => [entry.journalId, entry.workpaper]),
          }).digest;
          const rows: string[][] = [
            ...headerRows(header("Supporting workpaper notes", population)),
            ["Date", "Entry", "Journal ID", "Description", "Workpaper"].map(text),
            ...entries.map((entry) => [
              text(entry.date),
              text(entry.sequence),
              text(entry.journalId),
              text(entry.narration),
              text(entry.workpaper),
            ]),
          ];
          return {
            name: "workpapers",
            file: {
              path: WORKPAPERS_PATH,
              mediaType: CSV_TYPE,
              description:
                "Supporting workpaper notes (calculation schedules and rationale) attached to entries dated in the year, linked by Journal ID.",
              content: render(rows),
              population,
            },
            readme: README,
          };
        },
      ],
    };
  },
};
