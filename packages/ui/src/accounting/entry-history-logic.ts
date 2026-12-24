/** Pure view logic for who made an entry and what was done to it since (`EntryMadeBy`, `EntryHistory`). No clock or
 * DOM access. */
import { sameMaker } from "../changes/logic";
import type { MakerView } from "../changes/types";
import type { EntryAttachmentKind } from "./entry-notes";

/** What was done to an entry, as `journal.get` lists it. */
export type EntryHistoryKind = "created" | "posted" | "reversed" | "noted" | "attached";

/** One thing done to an entry: what, who and when. The maker is named as Activity names the maker of a change. */
export type EntryHistoryEventView = {
  readonly kind: EntryHistoryKind;
  /** An instant in UTC, as the service writes one. */
  readonly at: string;
  readonly by: MakerView;
  /** For a file that was added: what kind of file it is. */
  readonly attachment?: EntryAttachmentKind | undefined;
};

/** Who posted an entry and who approved it, as `journal.get` reads them (its result fits as it is). Every field is
 * absent for an entry whose maker the books never recorded: nothing is said of it, and nothing is guessed. */
export type EntryMakersView = {
  readonly postedBy?: MakerView | undefined;
  /** When it was posted: an instant. */
  readonly postedAt?: string | undefined;
  /** The person who decided the transaction this entry was posted from, when an agent or Rastrata posted it. */
  readonly approvedBy?: MakerView | undefined;
  /** What was done to the entry, oldest first. */
  readonly history?: readonly EntryHistoryEventView[] | undefined;
  /** Who is reading, named as a change they make would name them, so the line can say "you". */
  readonly caller?: MakerView | undefined;
};

/** A maker whose name the books recorded. */
export const known = (maker: MakerView | undefined): maker is MakerView =>
  maker !== undefined && maker.kind !== "unknown";

/** Whether the books recorded who posted the entry, so the line under its date can say it. */
export const madeByKnown = (view: EntryMakersView): boolean =>
  known(view.postedBy) && Boolean(view.postedAt);

/** Whether a history says more than the line above it, which already says who posted the entry, when, and who
 * approved it. A history of only "created" and "posted", by the people that line names, would repeat it (the owner
 * decided a line and posted it, or approved what an agent posted), so it is not shown. */
export function historySaysMore(
  events: readonly EntryHistoryEventView[] | undefined,
  line: Pick<EntryMakersView, "postedBy" | "approvedBy"> = {},
): boolean {
  const named = [line.postedBy, line.approvedBy].filter(known);
  const said = (event: EntryHistoryEventView): boolean =>
    (event.kind === "created" || event.kind === "posted") &&
    named.some((maker) => sameMaker(maker, event.by));
  return (events ?? []).some((event) => known(event.by) && !said(event));
}
