import { createSignal, For, type JSX, Show } from "solid-js";
import { Button } from "../button";
import { FileField } from "../file-field";
import { formatBytes } from "../format";
import { FileText } from "../icons";
import { Details } from "../kit/details";
import { Notice } from "../notice";
import { SelectField } from "../select-field";
import { TextArea } from "../text-field";
import { formatEvidenceDisplay, type LoadEvidence } from "./evidence-display";
import { EvidenceViewerDialog, type EvidenceViewerTarget } from "./evidence-viewer";
import {
  ATTACHMENT_KIND_OPTIONS,
  DropWords,
  EVIDENCE_ACCEPT,
  type EntryAttachmentKind,
  type UploadedEvidenceReceipt,
} from "./entry-notes";

/** A file kept with an entry that is still being written: uploaded to the book's files, and attached to
 * the entry when it is saved as a draft or posted. */
export interface EntryFormAttachment {
  readonly sha256: string;
  readonly kind: EntryAttachmentKind;
  readonly filename: string | null;
  readonly mediaType: string;
  readonly size: number;
}

export const entryFormNotesWords = {
  summary: "Notes & receipts",
  files: (count: number) => (count === 1 ? "1 file" : `${count} files`),
  note: "Supporting note",
  noteHint: "Kept with the entry and included in the year-end accountant pack.",
  filesLabel: "Receipts and invoices",
  choose: "Choose files",
  dropping: "Drop files to attach",
  uploading: "Uploading…",
  listLabel: "Files kept with this entry",
  kind: "Document type",
  view: "View",
  viewFile: (name: string) => `View ${name}`,
  remove: "Remove",
  removeFile: (name: string) => `Remove ${name}`,
  failedTitle: "The file was not uploaded",
  failedBody: "Try again, or choose another file.",
};

function guessKind(filename: string): EntryAttachmentKind {
  const lower = filename.toLowerCase();
  if (lower.includes("invoice") || lower.includes("inv")) return "invoice";
  if (lower.includes("check") || lower.includes("chk")) return "check_image";
  if (lower.includes("contract") || lower.includes("agreement") || lower.includes("w9"))
    return "contract";
  return "receipt";
}

export interface EntryFormNotesProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The supporting note: why the entry is what it is, kept with it. */
  readonly note: string;
  readonly onNoteChange: (note: string) => void;
  /** The files kept with the entry, in the order they were added. */
  readonly attachments: readonly EntryFormAttachment[];
  readonly onAttachmentsChange: (next: readonly EntryFormAttachment[]) => void;
  /** Puts one file in the book's files and says what was kept. Without it, files can be listed but not added. */
  readonly onUpload?: ((file: File) => Promise<UploadedEvidenceReceipt>) | undefined;
  /** Reads a kept file, so it can be looked at without leaving the form. */
  readonly onLoadEvidence?: LoadEvidence | undefined;
  readonly disabled?: boolean | undefined;
}

/** Notes & receipts while an entry is written: the supporting note and the receipts and invoices, kept with
 * the draft and attached to the entry when it posts. Closed until it is opened or holds something, as the
 * same section on a posted entry is quiet until it has something to say. Saving is the form's own Save draft
 * or Post; there is no Save of its own. */
export function EntryFormNotes(props: EntryFormNotesProps): JSX.Element {
  const w = entryFormNotesWords;
  const [uploading, setUploading] = createSignal(false);
  const [failed, setFailed] = createSignal<string | null>(null);
  const [viewing, setViewing] = createSignal<EvidenceViewerTarget | null>(null);

  const add = async (files: readonly File[]) => {
    const upload = props.onUpload;
    if (!upload || files.length === 0) return;
    setFailed(null);
    setUploading(true);
    try {
      let next = [...props.attachments];
      for (const file of files) {
        const receipt = await upload(file);
        if (next.some((item) => item.sha256 === receipt.sha256)) continue;
        const name = receipt.name ?? file.name;
        next = [
          ...next,
          {
            sha256: receipt.sha256,
            kind: guessKind(name),
            filename: name,
            mediaType: receipt.mediaType,
            size: receipt.size,
          },
        ];
        props.onAttachmentsChange(next);
      }
    } catch (cause) {
      setFailed(cause instanceof Error ? cause.message : w.failedBody);
    } finally {
      setUploading(false);
    }
  };

  const change = (sha256: string, kind: EntryAttachmentKind) =>
    props.onAttachmentsChange(
      props.attachments.map((item) => (item.sha256 === sha256 ? { ...item, kind } : item)),
    );
  const remove = (sha256: string) =>
    props.onAttachmentsChange(props.attachments.filter((item) => item.sha256 !== sha256));

  return (
    <div class="rt-entry-workpaper rt-entry-form-notes">
      <Details
        summary={w.summary}
        open={props.open}
        onOpenChange={props.onOpenChange}
        preview={props.attachments.length > 0 ? w.files(props.attachments.length) : undefined}
      >
        <div class="rt-entry-form-notes-body">
          <TextArea
            label={w.note}
            hint={w.noteHint}
            rows={4}
            maxLength={16_000}
            disabled={props.disabled}
            value={props.note}
            onInput={(event) => props.onNoteChange(event.currentTarget.value)}
          />
          <div class="rt-notes-upload">
            <Show when={props.onUpload}>
              <FileField
                drop
                multiple
                label={w.filesLabel}
                button={w.choose}
                accept={EVIDENCE_ACCEPT}
                disabled={props.disabled || uploading()}
                onFile={(file) => void add([file])}
                onFiles={(files) => void add(files)}
                lead={(dragging) => (
                  <span class="rt-notes-drop-copy">
                    {uploading() ? w.uploading : dragging() ? w.dropping : <DropWords />}
                  </span>
                )}
              />
            </Show>
            <Show when={failed()}>
              {(message) => (
                <Notice tone="problem" title={w.failedTitle} role="alert">
                  <p>{message()}</p>
                </Notice>
              )}
            </Show>
            <Show when={props.attachments.length > 0}>
              <ul class="rt-evidence-list" aria-label={w.listLabel}>
                <For each={props.attachments}>
                  {(item) => {
                    const display = () => formatEvidenceDisplay(item, {});
                    const name = () => display().label;
                    return (
                      <li class="rt-evidence-row rt-evidence-staged">
                        <div class="rt-evidence-info">
                          <span class="rt-evidence-name">
                            <FileText class="rt-inbox-receipt-icon" aria-hidden="true" />
                            <bdi>{name()}</bdi>
                          </span>
                          <span class="rt-evidence-meta">
                            <span>{formatBytes(item.size)}</span>
                          </span>
                        </div>
                        <div class="rt-evidence-staged-controls">
                          <SelectField
                            label={w.kind}
                            hideLabel
                            items={ATTACHMENT_KIND_OPTIONS}
                            value={item.kind}
                            disabled={props.disabled}
                            onChange={(next) => change(item.sha256, next as EntryAttachmentKind)}
                          />
                          <Show when={props.onLoadEvidence}>
                            <Button
                              variant="quiet"
                              size="sm"
                              label={w.view}
                              aria-label={w.viewFile(name())}
                              onClick={() =>
                                setViewing({
                                  sha256: item.sha256,
                                  title: name(),
                                  format: display().format,
                                  downloadName: display().downloadName,
                                })
                              }
                            />
                          </Show>
                          <Button
                            variant="quiet"
                            size="sm"
                            label={w.remove}
                            aria-label={w.removeFile(name())}
                            disabled={props.disabled}
                            onClick={() => remove(item.sha256)}
                          />
                        </div>
                      </li>
                    );
                  }}
                </For>
              </ul>
            </Show>
          </div>
        </div>
      </Details>
      <EvidenceViewerDialog
        target={viewing()}
        onClose={() => setViewing(null)}
        onLoadEvidence={props.onLoadEvidence}
      />
    </div>
  );
}
