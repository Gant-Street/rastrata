import { createEffect, createMemo, createSignal, For, type JSX, on, Show } from "solid-js";
import { Button } from "../button";
import { FileField } from "../file-field";
import { formatBytes } from "../format";
import { FileText } from "../icons";
import { Notice } from "../notice";
import { SelectField, type SelectItem } from "../select-field";
import { TextArea, TextField } from "../text-field";
import { formatEvidenceDisplay, type LoadEvidence } from "./evidence-display";
import { EvidenceViewerDialog, type EvidenceViewerTarget } from "./evidence-viewer";

export type EntryTaxTag =
  | "de_minimis_safe_harbor"
  | "mixed_use"
  | "owner_draw"
  | "owner_contribution"
  | "reportable_1099"
  | "non_deductible";

export type EntryAttachmentKind = "receipt" | "invoice" | "check_image" | "contract" | "other";

export interface EntryAttachmentItem {
  readonly sha256: string;
  readonly kind: EntryAttachmentKind;
  readonly filename: string | null;
  readonly mediaType: string;
  readonly size: number;
  readonly summary: string | null;
  readonly attachedAt?: string | undefined;
}

export interface EntryNotesValue {
  readonly workpaper: string | null;
  readonly externalRef: string | null;
  readonly payeeId: string | null;
  readonly taxTag: EntryTaxTag | null;
  readonly businessPct: number | null;
  readonly attachments: readonly EntryAttachmentItem[];
}

export interface StagedAttachment {
  readonly sha256: string;
  readonly kind: EntryAttachmentKind;
  readonly filename: string;
  readonly mediaType: string;
  readonly size: number;
}

export interface EntryNotesPatch {
  readonly workpaper: string | null;
  readonly externalRef: string | null;
  readonly payeeId: string | null;
  readonly taxTag: EntryTaxTag | null;
  readonly businessPct: number | null;
  readonly newAttachments: readonly {
    readonly sha256: string;
    readonly kind: EntryAttachmentKind;
    readonly filename?: string | undefined;
  }[];
}

export interface EntryPayeeOption {
  readonly id: string;
  readonly name: string;
}

export interface UploadedEvidenceReceipt {
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  readonly name?: string | undefined;
}

export const TAX_TAG_LABELS: Readonly<Record<EntryTaxTag, string>> = {
  de_minimis_safe_harbor: "De minimis safe harbor",
  mixed_use: "Mixed use",
  owner_draw: "Owner draw",
  owner_contribution: "Owner contribution",
  reportable_1099: "1099 reportable",
  non_deductible: "Non-deductible",
};

export const TAX_TAG_OPTIONS: readonly SelectItem[] = [
  { value: "", label: "None" },
  { value: "de_minimis_safe_harbor", label: TAX_TAG_LABELS.de_minimis_safe_harbor },
  { value: "mixed_use", label: TAX_TAG_LABELS.mixed_use },
  { value: "owner_draw", label: TAX_TAG_LABELS.owner_draw },
  { value: "owner_contribution", label: TAX_TAG_LABELS.owner_contribution },
  { value: "reportable_1099", label: TAX_TAG_LABELS.reportable_1099 },
  { value: "non_deductible", label: TAX_TAG_LABELS.non_deductible },
];

export const ATTACHMENT_KIND_LABELS: Readonly<Record<EntryAttachmentKind, string>> = {
  receipt: "Receipt",
  invoice: "Invoice",
  check_image: "Check image",
  contract: "Contract",
  other: "Document",
};

export const ATTACHMENT_KIND_OPTIONS: readonly SelectItem[] = [
  { value: "receipt", label: ATTACHMENT_KIND_LABELS.receipt },
  { value: "invoice", label: ATTACHMENT_KIND_LABELS.invoice },
  { value: "check_image", label: ATTACHMENT_KIND_LABELS.check_image },
  { value: "contract", label: ATTACHMENT_KIND_LABELS.contract },
  { value: "other", label: ATTACHMENT_KIND_LABELS.other },
];

export const EVIDENCE_ACCEPT =
  ".pdf,.jpg,.jpeg,.png,.webp,.txt,.json,application/pdf,image/jpeg,image/png,image/webp,text/plain,application/json";

function guessKindFromName(filename: string): EntryAttachmentKind {
  const lower = filename.toLowerCase();
  if (lower.includes("invoice") || lower.includes("inv")) return "invoice";
  if (lower.includes("check") || lower.includes("chk")) return "check_image";
  if (lower.includes("contract") || lower.includes("agreement") || lower.includes("w9"))
    return "contract";
  return "receipt";
}

export interface EntryNotesProps {
  readonly entryId: string;
  readonly value: EntryNotesValue;
  readonly payees?: readonly EntryPayeeOption[] | undefined;
  readonly editable?: boolean | undefined;
  readonly initialEditing?: boolean | undefined;
  readonly evidenceHref: (sha256: string) => string;
  readonly onLoadEvidence?: LoadEvidence | undefined;
  readonly merchant?: string | null | undefined;
  readonly date?: string | null | undefined;
  readonly onUpload?: ((file: File) => Promise<UploadedEvidenceReceipt>) | undefined;
  readonly onSave?: ((patch: EntryNotesPatch) => Promise<void>) | undefined;
}

/** Ledger-styled supporting notes, references, payee attribution, tax classification, and attached
 * receipts/invoices for a posted journal entry. Never mutates posted financial figures. */
export function EntryNotes(props: EntryNotesProps) {
  const [editing, setEditing] = createSignal(props.initialEditing === true);
  const [workpaper, setWorkpaper] = createSignal(props.value.workpaper ?? "");
  const [externalRef, setExternalRef] = createSignal(props.value.externalRef ?? "");
  const [payeeId, setPayeeId] = createSignal(props.value.payeeId ?? "");
  const [taxTag, setTaxTag] = createSignal(props.value.taxTag ?? "");
  const [businessPct, setBusinessPct] = createSignal(
    props.value.businessPct !== null ? String(props.value.businessPct) : "",
  );
  const [staged, setStaged] = createSignal<readonly StagedAttachment[]>([]);
  const [uploading, setUploading] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [viewing, setViewing] = createSignal<EvidenceViewerTarget | null>(null);

  const evidenceContext = () => ({
    merchant: props.merchant ?? payeeName() ?? undefined,
    date: props.date ?? undefined,
  });

  const showBusinessPct = () => taxTag() === "mixed_use" || props.value.businessPct !== null;

  const resetForm = () => {
    setWorkpaper(props.value.workpaper ?? "");
    setExternalRef(props.value.externalRef ?? "");
    setPayeeId(props.value.payeeId ?? "");
    setTaxTag(props.value.taxTag ?? "");
    setBusinessPct(props.value.businessPct !== null ? String(props.value.businessPct) : "");
    setStaged([]);
    setError(null);
  };

  createEffect(
    on(
      () => props.entryId,
      () => {
        setEditing(props.initialEditing === true);
        resetForm();
      },
      { defer: true },
    ),
  );

  const payeeName = createMemo(() => {
    const id = props.value.payeeId;
    if (!id) return null;
    return props.payees?.find((p) => p.id === id)?.name ?? "Unknown payee";
  });

  const payeeItems = createMemo<readonly SelectItem[]>(() => [
    { value: "", label: "Automatic" },
    ...(props.payees ?? []).map((p) => ({ value: p.id, label: p.name })),
  ]);

  const hasContent = createMemo(
    () =>
      Boolean(props.value.workpaper) ||
      Boolean(props.value.externalRef) ||
      Boolean(props.value.payeeId) ||
      Boolean(props.value.taxTag) ||
      props.value.businessPct !== null ||
      props.value.attachments.length > 0,
  );

  const canEdit = () => props.editable === true && props.onSave !== undefined;

  const handleFiles = async (files: File[]) => {
    if (!props.onUpload || files.length === 0) return;
    setError(null);
    setUploading(true);
    try {
      for (const file of files) {
        const receipt = await props.onUpload(file);
        const alreadyExisting = props.value.attachments.some((a) => a.sha256 === receipt.sha256);
        const alreadyStaged = staged().some((a) => a.sha256 === receipt.sha256);
        if (alreadyExisting || alreadyStaged) continue;
        const name = receipt.name ?? file.name;
        setStaged((prev) => [
          ...prev,
          {
            sha256: receipt.sha256,
            kind: guessKindFromName(name),
            filename: name,
            mediaType: receipt.mediaType,
            size: receipt.size,
          },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload the file.");
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (event: Event) => {
    event.preventDefault();
    if (!props.onSave || saving() || uploading()) return;
    setError(null);

    const rawPct = showBusinessPct() ? businessPct().trim() : "";
    let parsedPct: number | null = null;
    if (rawPct !== "") {
      if (!/^\d{1,3}$/.test(rawPct)) {
        setError("Business use must be a whole number from 0 to 100.");
        return;
      }
      const n = Number(rawPct);
      if (n < 0 || n > 100) {
        setError("Business use must be a whole number from 0 to 100.");
        return;
      }
      parsedPct = n;
    }

    const patch: EntryNotesPatch = {
      workpaper: workpaper().trim() || null,
      externalRef: externalRef().trim() || null,
      payeeId: payeeId() || null,
      taxTag: (taxTag() || null) as EntryTaxTag | null,
      businessPct: parsedPct,
      newAttachments: staged().map((item) => ({
        sha256: item.sha256,
        kind: item.kind,
        filename: item.filename,
      })),
    };

    const unchanged =
      patch.workpaper === props.value.workpaper &&
      patch.externalRef === props.value.externalRef &&
      patch.payeeId === props.value.payeeId &&
      patch.taxTag === props.value.taxTag &&
      patch.businessPct === props.value.businessPct &&
      patch.newAttachments.length === 0;
    if (unchanged) {
      setEditing(false);
      return;
    }

    setSaving(true);
    try {
      await props.onSave(patch);
      setStaged([]);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save notes and receipts.");
    } finally {
      setSaving(false);
    }
  };

  /** The files kept with the entry: a row each, under a hairline, as wide as the form. While the notes are being
   * edited they are in the form, under its Receipts and invoices. */
  const attached = () => (
    <Show when={props.value.attachments.length > 0}>
      <ul class="rt-inbox-receipt-list" aria-label="Attached files">
        <For each={props.value.attachments}>
          {(item) => {
            const display = () => formatEvidenceDisplay(item, evidenceContext());
            const showFormat = () => {
              const fmt = display().format;
              return fmt && !display().label.toLowerCase().endsWith(`.${fmt.toLowerCase()}`)
                ? fmt
                : null;
            };
            const kindLabel = () => {
              const label = ATTACHMENT_KIND_LABELS[item.kind];
              return display().label.toLowerCase().includes(label.toLowerCase()) ? null : label;
            };
            const rowBody = () => (
              <span class="rt-evidence-info">
                <span class="rt-evidence-name">
                  <FileText class="rt-inbox-receipt-icon" aria-hidden="true" />
                  <bdi>{display().label}</bdi>
                  <Show when={showFormat()}>
                    {(fmt) => <span class="rt-evidence-format">{fmt()}</span>}
                  </Show>
                </span>
                <span class="rt-evidence-meta">
                  <Show when={kindLabel()}>{(label) => <span>{label()}</span>}</Show>
                  <span>{formatBytes(item.size)}</span>
                </span>
                <Show when={item.summary && !editing()}>
                  {(summary) => (
                    <span class="rt-evidence-summary">
                      <bdi>{summary()}</bdi>
                    </span>
                  )}
                </Show>
              </span>
            );
            return (
              <li>
                <Show
                  when={props.onLoadEvidence}
                  fallback={
                    <a
                      class="rt-inbox-receipt-btn"
                      style={{ "text-decoration": "none" }}
                      href={props.evidenceHref(item.sha256)}
                      download={display().downloadName}
                    >
                      {rowBody()}
                      <span class="rt-inbox-receipt-action">Download</span>
                    </a>
                  }
                >
                  <button
                    type="button"
                    class="rt-inbox-receipt-btn"
                    onClick={() =>
                      setViewing({
                        sha256: item.sha256,
                        title: display().label,
                        format: showFormat(),
                        downloadName: display().downloadName,
                        summary: item.summary,
                      })
                    }
                  >
                    {rowBody()}
                    <span class="rt-inbox-receipt-action">View</span>
                  </button>
                </Show>
              </li>
            );
          }}
        </For>
      </ul>
    </Show>
  );

  return (
    <Show when={hasContent() || canEdit()}>
      <section class="rt-entry-notes" aria-labelledby="entry-notes-title">
        <div class="rt-notes-head">
          <h2 id="entry-notes-title">Notes &amp; receipts</h2>
          <Show when={canEdit() && !editing()}>
            <Button
              variant="secondary"
              size="sm"
              label={hasContent() ? "Edit" : "Add note or receipt"}
              onClick={() => {
                resetForm();
                setEditing(true);
              }}
            />
          </Show>
        </div>

        <Show
          when={editing()}
          fallback={
            <Show when={hasContent()}>
              <Show
                when={
                  payeeName() ||
                  props.value.externalRef ||
                  props.value.taxTag ||
                  props.value.businessPct !== null
                }
              >
                <dl class="rt-notes-facts">
                  <Show when={payeeName()}>
                    {(name) => (
                      <div>
                        <dt>Payee</dt>
                        <dd>
                          <bdi>{name()}</bdi>
                        </dd>
                      </div>
                    )}
                  </Show>
                  <Show when={props.value.externalRef}>
                    {(ref) => (
                      <div>
                        <dt>Reference</dt>
                        <dd class="rt-mono">
                          <bdi>{ref()}</bdi>
                        </dd>
                      </div>
                    )}
                  </Show>
                  <Show when={props.value.taxTag}>
                    {(tag) => (
                      <div>
                        <dt>Tax tag</dt>
                        <dd>{TAX_TAG_LABELS[tag()]}</dd>
                      </div>
                    )}
                  </Show>
                  <Show when={props.value.businessPct !== null}>
                    <div>
                      <dt>Business use</dt>
                      <dd>{`${props.value.businessPct}%`}</dd>
                    </div>
                  </Show>
                </dl>
              </Show>

              <Show when={props.value.workpaper}>
                {(note) => (
                  <pre class="rt-workpaper-text" data-facts="">
                    <bdi dir="auto">{note()}</bdi>
                  </pre>
                )}
              </Show>
              {attached()}
            </Show>
          }
        >
          <form class="rt-notes-form" onSubmit={(e) => void handleSubmit(e)}>
            <TextArea
              label="Supporting note"
              rows={4}
              value={workpaper()}
              placeholder="Add a note"
              disabled={saving()}
              onInput={(e) => setWorkpaper(e.currentTarget.value)}
            />

            <div class="rt-notes-grid">
              <TextField
                label="Reference"
                value={externalRef()}
                placeholder="Invoice, order, or check number"
                disabled={saving()}
                onInput={(e) => setExternalRef(e.currentTarget.value)}
              />
              <Show when={(props.payees?.length ?? 0) > 0}>
                <SelectField
                  label="Payee"
                  items={payeeItems()}
                  value={payeeId()}
                  disabled={saving()}
                  onChange={setPayeeId}
                />
              </Show>
              <SelectField
                label="Tax tag"
                items={TAX_TAG_OPTIONS}
                value={taxTag()}
                disabled={saving()}
                onChange={setTaxTag}
              />
              <Show when={showBusinessPct()}>
                <TextField
                  label="Business use (%)"
                  inputMode="numeric"
                  value={businessPct()}
                  placeholder="100"
                  disabled={saving()}
                  onInput={(e) => setBusinessPct(e.currentTarget.value)}
                />
              </Show>
            </div>

            <div class="rt-notes-upload">
              <Show when={props.onUpload}>
                <FileField
                  drop
                  multiple
                  label="Receipts and invoices"
                  button="Choose files"
                  accept={EVIDENCE_ACCEPT}
                  disabled={saving() || uploading()}
                  onFile={(file) => void handleFiles([file])}
                  onFiles={(files) => void handleFiles(files)}
                  lead={(dragging) => (
                    <span class="rt-notes-drop-copy">
                      {uploading() ? (
                        "Uploading…"
                      ) : dragging() ? (
                        "Drop files to attach"
                      ) : (
                        <DropWords />
                      )}
                    </span>
                  )}
                />
              </Show>

              {attached()}

              <Show when={staged().length > 0}>
                <ul class="rt-evidence-list" aria-label="Files to attach">
                  <For each={staged()}>
                    {(item) => (
                      <li class="rt-evidence-row rt-evidence-staged">
                        <div class="rt-evidence-info">
                          <span class="rt-evidence-name">
                            <bdi>{item.filename}</bdi>
                          </span>
                          <span class="rt-evidence-meta">
                            <span>{formatBytes(item.size)}</span>
                          </span>
                        </div>
                        <div class="rt-evidence-staged-controls">
                          <SelectField
                            label="Document type"
                            hideLabel
                            items={ATTACHMENT_KIND_OPTIONS}
                            value={item.kind}
                            disabled={saving()}
                            onChange={(next) =>
                              setStaged((prev) =>
                                prev.map((row) =>
                                  row.sha256 === item.sha256
                                    ? { ...row, kind: next as EntryAttachmentKind }
                                    : row,
                                ),
                              )
                            }
                          />
                          <Button
                            variant="quiet"
                            size="sm"
                            label="Remove"
                            disabled={saving()}
                            onClick={() =>
                              setStaged((prev) => prev.filter((row) => row.sha256 !== item.sha256))
                            }
                          />
                        </div>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </div>

            <Show when={error()}>
              {(msg) => (
                <Notice tone="problem" title="Could not save" role="alert">
                  <p>{msg()}</p>
                </Notice>
              )}
            </Show>

            <div class="rt-notes-actions">
              <Button
                variant="quiet"
                size="sm"
                label="Cancel"
                disabled={saving()}
                onClick={() => {
                  resetForm();
                  setEditing(false);
                }}
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                label="Save"
                pending={saving()}
                pendingLabel="Saving…"
                disabled={uploading()}
              />
            </div>
          </form>
        </Show>
      </section>
      <EvidenceViewerDialog
        target={viewing()}
        onClose={() => setViewing(null)}
        onLoadEvidence={props.onLoadEvidence}
      />
    </Show>
  );
}

/** What the drop zone for receipts says: on a wide screen that a file can be chosen or dropped on it, on a phone
 * (where nothing is dragged) only that files can be chosen. Both name the kinds it takes. */
export function DropWords(): JSX.Element {
  return (
    <>
      <span class="rt-notes-drop-wide">{DROP_WORDS.wide}</span>
      <span class="rt-notes-drop-narrow">{DROP_WORDS.narrow}</span>
    </>
  );
}

export const DROP_WORDS = {
  wide: "Click to upload or drag and drop (PDF, JPG, PNG, WebP or TXT)",
  narrow: "Choose files (PDF, JPG, PNG, WebP or TXT)",
} as const;
