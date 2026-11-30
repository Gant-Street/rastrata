import type {
  BookUpdateInput,
  EntryAnnotateInput,
  EntryAnnotationReadInput,
  InboxRecategorizeInput,
  InboxUndoInput,
  JournalPostInput,
} from "../../client-contracts.gen.ts";
import { describePrincipal } from "../../agent/principal.ts";
import type { SliceHandlers } from "../types.ts";
import { annotateEntry, getEntryAnnotation } from "./annotate.ts";
import { postEntry } from "./post.ts";
import { recategorizeItems } from "./recategorize.ts";
import { updateBook } from "./settings.ts";
import { undoItems } from "./undo.ts";

export const entriesHandlers: SliceHandlers = {
  "journal.post": (input, { service, access, operationId }) =>
    postEntry(service, access, input as JournalPostInput, operationId),
  "entries.annotate": (input, { service, access, operationId }) =>
    annotateEntry(
      service,
      input as EntryAnnotateInput,
      operationId,
      describePrincipal(access.principal),
    ),
  "entries.annotation": (input, { service }) =>
    getEntryAnnotation(service, input as EntryAnnotationReadInput),
  "inbox.undo": (input, { service, access, operationId }) =>
    undoItems(service, input as InboxUndoInput, operationId, describePrincipal(access.principal)),
  "inbox.recategorize": (input, { service, access, operationId }) =>
    recategorizeItems(service, access, input as InboxRecategorizeInput, operationId),
  "book.update": (input, { service, access, operationId }) =>
    updateBook(service, input as BookUpdateInput, operationId, describePrincipal(access.principal)),
};
