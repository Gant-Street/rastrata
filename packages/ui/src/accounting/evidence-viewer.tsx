/** Authenticated inline receipt and invoice preview dialog built on Ark UI `Dialog`.
 * Fetches bytes through the caller's authenticated loader so both hosted (Bearer JWT) and local
 * workspaces preview PDFs, images, and OCR files inline without leaving the current workflow. */
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { Button } from "../button";
import { Dialog } from "../dialog";
import { Notice } from "../notice";
import { PageSkeleton } from "../skeleton";
import {
  type EvidenceFileData,
  formatReceiptOcrJson,
  type LoadEvidence,
  triggerBlobDownload,
} from "./evidence-display";

export interface EvidenceViewerTarget {
  readonly sha256: string;
  readonly title: string;
  readonly format: string | null;
  readonly downloadName: string;
  readonly summary?: string | null | undefined;
}

export interface EvidenceViewerDialogProps {
  readonly target: EvidenceViewerTarget | null;
  readonly onClose: () => void;
  readonly onLoadEvidence?: LoadEvidence | undefined;
}

export function EvidenceViewerDialog(props: EvidenceViewerDialogProps) {
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [loaded, setLoaded] = createSignal<EvidenceFileData | null>(null);
  const [blobUrl, setBlobUrl] = createSignal<string | null>(null);
  const [textPreview, setTextPreview] = createSignal<string | null>(null);

  createEffect(() => {
    const current = props.target;
    const loader = props.onLoadEvidence;
    setLoaded(null);
    setError(null);
    setTextPreview(null);
    setBlobUrl(null);
    if (!current) {
      setLoading(false);
      return;
    }
    if (!loader) {
      setLoading(false);
      setError("File preview is not available here.");
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setLoading(true);

    void loader(current.sha256)
      .then(async (file) => {
        if (cancelled) return;
        setLoaded(file);
        const media = file.mediaType.split(";")[0]?.trim().toLowerCase() ?? "";
        if (media === "application/json" || media === "text/plain") {
          const rawText = await file.blob.text();
          if (cancelled) return;
          if (media === "application/json") {
            const readable = formatReceiptOcrJson(rawText);
            setTextPreview(readable);
          } else {
            setTextPreview(rawText);
          }
        } else {
          objectUrl = URL.createObjectURL(file.blob);
          setBlobUrl(objectUrl);
        }
      })
      .catch((cause) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : "Could not load this file.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    onCleanup(() => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    });
  });

  const media = () => loaded()?.mediaType.split(";")[0]?.trim().toLowerCase() ?? "";
  const isImage = () => media().startsWith("image/");
  const isPdf = () => media() === "application/pdf";

  const handleDownload = () => {
    const file = loaded();
    const target = props.target;
    if (!file || !target) return;
    triggerBlobDownload(file.blob, target.downloadName || file.filename);
  };

  const handleOpenTab = () => {
    const url = blobUrl();
    if (!url) return;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const showTitleFormat = () => {
    const target = props.target;
    if (!target?.format) return null;
    return target.title.toLowerCase().endsWith(`.${target.format.toLowerCase()}`)
      ? null
      : target.format;
  };

  return (
    <Dialog
      open={props.target !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      title={
        <span class="rt-evidence-dialog-title">
          <bdi>{props.target?.title ?? "Receipt"}</bdi>
          <Show when={showTitleFormat()}>
            {(fmt) => <span class="rt-evidence-format">{fmt()}</span>}
          </Show>
        </span>
      }
      closeLabel="Close"
      class="rt-evidence-dialog"
      footer={
        <>
          <Show when={loaded() && blobUrl()}>
            <Button variant="quiet" size="sm" label="Open in new tab" onClick={handleOpenTab} />
          </Show>
          <Show when={loaded()}>
            <Button variant="secondary" size="sm" label="Download" onClick={handleDownload} />
          </Show>
          <Button variant="primary" size="sm" label="Close" onClick={props.onClose} />
        </>
      }
    >
      <Show when={loading()}>
        <PageSkeleton shape="chart" delay={0} label="Loading file…" />
      </Show>
      <Show when={error()}>
        {(msg) => (
          <Notice tone="problem" title="Could not open file" role="alert">
            <p>{msg()}</p>
          </Notice>
        )}
      </Show>
      <Show when={!loading() && !error() && loaded()}>
        <div class="rt-evidence-viewer-stage">
          <Show when={isImage() && blobUrl()}>
            {(url) => (
              <img
                class="rt-evidence-preview-image"
                src={url()}
                alt={props.target?.title ?? "Receipt"}
              />
            )}
          </Show>
          <Show when={isPdf() && blobUrl()}>
            {(url) => (
              <iframe
                class="rt-evidence-preview-pdf"
                src={url()}
                title={props.target?.title ?? "Receipt"}
              />
            )}
          </Show>
          <Show when={textPreview()}>
            {(content) => <pre class="rt-evidence-preview-text">{content()}</pre>}
          </Show>
          <Show when={!isImage() && !isPdf() && !textPreview()}>
            <p class="rt-evidence-viewer-status">
              Preview is not available for this file type. Download it to open on your device.
            </p>
          </Show>
        </div>
      </Show>
      <Show when={props.target?.summary}>
        {(summary) => (
          <div class="rt-evidence-viewer-summary">
            <p class="rt-evidence-viewer-summary-label">Extracted details</p>
            <p class="rt-evidence-summary">
              <bdi>{summary()}</bdi>
            </p>
          </div>
        )}
      </Show>
    </Dialog>
  );
}
