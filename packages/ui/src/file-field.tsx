import { FileUpload, useFileUpload } from "@ark-ui/solid/file-upload";
import { type JSX, Show } from "solid-js";
import { buttonAttrs } from "./button";

/** Ark UI trigger for callers embedding a custom trigger inside `FileField`. */
export const FileFieldTrigger = FileUpload.Trigger;

/** Choose one or more files, with a button; where `drop` is set, the field renders Ark UI's
 * native clickable, keyboard-accessible, drag-and-drop Dropzone. The field keeps no file of its
 * own: it reports the file and clears Ark's store so choosing the same file again always reports
 * it again. */
export function FileField(props: {
  /** What the file is ("Xero's chart of accounts"). It names the field for assistive technology. */
  label: string;
  /** Keep the label for assistive technology only, where the button's own words say what the file is. */
  hideLabel?: boolean | undefined;
  /** A name of the caller's own for the label, where a screen sets it its own way. */
  labelClass?: string | undefined;
  /** The button's words in button-only mode ("Choose a file", "Choose another file"). */
  button: string;
  variant?: "primary" | "secondary" | undefined;
  /** The kinds of file the picker offers, as an input's `accept`: ".csv,text/csv". */
  accept?: string | undefined;
  disabled?: boolean | undefined;
  /** Ids of text that describes the field (a hint, an error), and whether what was chosen is wrong. */
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
  onFile: (file: File) => void;
  /** Allow choosing or dropping multiple files at once; all files are reported in order. */
  multiple?: boolean | undefined;
  onFiles?: ((files: File[]) => void) | undefined;
  /** More than one file was dropped; none is reported. */
  onTooMany?: (() => void) | undefined;
  /** Render as a clickable drag-and-drop dropzone instead of a standalone button. */
  drop?: boolean | undefined;
  /** Shows the look of a file held over the field without one, for stories and tests. */
  dragging?: boolean | undefined;
  /** Content rendered inside the dropzone (or above the button in button-only mode). */
  lead?: ((dragging: () => boolean) => JSX.Element) | undefined;
  /** Rendered below the dropzone (e.g. a selected file chip) or beside the button in button-only mode. */
  beside?: JSX.Element;
  /** Under the dropzone or button: progress, validation errors. */
  children?: JSX.Element;
  class?: string | undefined;
  /** A name of the caller's own for the line the button is on in button-only mode. */
  actionsClass?: string | undefined;
}): JSX.Element {
  const take = (accepted: File[], rejected: { file: File; errors: string[] }[]) => {
    const all = [...accepted, ...rejected.map((item) => item.file)];
    if (props.multiple) {
      if (all.length === 0) return;
      if (props.onFiles) {
        props.onFiles(all);
        return;
      }
      const first = all[0];
      if (first) props.onFile(first);
      return;
    }
    if (all.length > 1) {
      props.onTooMany?.();
      return;
    }
    const file = all[0];
    if (file) props.onFile(file);
  };
  const upload = useFileUpload(() => ({
    maxFiles: props.multiple ? 24 : 1,
    disabled: props.disabled ?? false,
    invalid: props.invalid ?? false,
    allowDrop: props.drop ?? false,
    onFileChange: (detail) => {
      if (detail.acceptedFiles.length + detail.rejectedFiles.length === 0) return;
      // Clear Ark's internal list before notifying the caller so the same file can be re-selected
      // even if the caller immediately disables the field while uploading.
      upload().clearFiles();
      take(detail.acceptedFiles, detail.rejectedFiles);
    },
  }));
  const buttonMode = (dragging: () => boolean) => (
    <>
      {props.lead?.(dragging)}
      <div class={props.actionsClass ?? "rt-file-actions"}>
        <FileUpload.Trigger {...buttonAttrs({ variant: props.variant ?? "secondary" })}>
          {props.button}
        </FileUpload.Trigger>
        {props.beside}
      </div>
      {props.children}
    </>
  );
  return (
    <FileUpload.RootProvider
      value={upload}
      class={props.class ? `rt-file ${props.class}` : "rt-file"}
    >
      <FileUpload.Label class={props.hideLabel ? "rt-sr-only" : props.labelClass}>
        {props.label}
      </FileUpload.Label>
      {(() => {
        const dragging = () => (props.dragging ?? false) || upload().dragging;
        return (
          <Show when={props.drop} fallback={buttonMode(dragging)}>
            <FileUpload.Dropzone
              class="rt-file-drop"
              aria-label={props.label}
              aria-describedby={props.describedBy}
              data-dragging={dragging() ? "" : undefined}
              data-invalid={props.invalid ? "" : undefined}
            >
              {props.lead?.(dragging)}
            </FileUpload.Dropzone>
            {props.beside}
            {props.children}
          </Show>
        );
      })()}
      {/* The kinds are told to the picker only. Told to Ark, a file of another kind is turned away before
          the screen hears of it. */}
      <FileUpload.HiddenInput
        {...(props.accept ? { accept: props.accept } : {})}
        aria-describedby={props.describedBy}
        aria-invalid={props.invalid ? "true" : undefined}
      />
    </FileUpload.RootProvider>
  );
}
