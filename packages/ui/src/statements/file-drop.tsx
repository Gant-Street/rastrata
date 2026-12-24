import { createSignal, createUniqueId, Show } from "solid-js";
import { FileField } from "../file-field";
import { FieldError } from "../field";
import { FileText, Upload } from "../icons";
import { Progress } from "../progress";
import { formatBytes } from "../format";
import { shownName } from "./format";
import type { UploadState } from "./types";
import { words } from "./words";

/** Clickable, keyboard-accessible, drag-and-drop file dropzone built natively on Ark UI's
 * FileUpload.Dropzone. Clicking anywhere in the dropzone or pressing Enter/Space opens the
 * system file picker. Once a file is chosen the zone gives way to one row for the file: its name, its size in
 * grey, and Replace at the right. On a phone the zone says "Choose a file", without drag and drop. */
export function ImportFileDrop(props: {
  state: UploadState;
  /** The file already chosen, when there is one. */
  fileName?: string | undefined;
  fileSize?: number | undefined;
  /** What is wrong with the file or the upload, in words a person can act on. */
  error?: string | undefined;
  disabled?: boolean | undefined;
  /** Shows the dragging look without a drag, for stories and tests. */
  dragging?: boolean | undefined;
  /** The words and the kinds of file when the drop is for something other than a statement. */
  copy?: { title: string; hint: string; accept: string } | undefined;
  /** Accept multiple files dropped or chosen at once. */
  multiple?: boolean | undefined;
  onFile: (file: File) => void;
  onFiles?: ((files: File[]) => void) | undefined;
}) {
  const uid = createUniqueId();
  const hintId = `${uid}-hint`;
  const errorId = `${uid}-error`;
  const [dropProblem, setDropProblem] = createSignal("");
  const busy = () => props.state === "reading" || props.state === "uploading";
  const inactive = () => props.disabled === true || busy();
  const problem = () => props.error ?? dropProblem();
  const formatLine = () => props.copy?.hint ?? words.dropFormats;
  /** A file is chosen and nothing is in flight: the zone becomes the file's own row. */
  const chosen = () => Boolean(props.fileName) && !busy();
  const name = () => shownName(props.fileName ?? "");
  return (
    <FileField
      class={chosen() ? "rt-imp-drop rt-imp-drop-chosen" : "rt-imp-drop"}
      label={props.copy?.title ?? words.dropLabel}
      hideLabel
      drop={!chosen()}
      multiple={props.multiple}
      dragging={props.dragging}
      button={words.replaceFile}
      variant="secondary"
      actionsClass="rt-imp-drop-replace"
      accept={
        props.copy?.accept ??
        ".csv,.xlsx,.ofx,.qfx,.qbo,.txt,.tsv,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/x-ofx,application/vnd.intu.qfx,application/vnd.intu.qbo"
      }
      disabled={inactive()}
      invalid={Boolean(problem())}
      describedBy={
        [chosen() ? "" : hintId, problem() ? errorId : ""].filter(Boolean).join(" ") || undefined
      }
      onFile={(file) => {
        setDropProblem("");
        props.onFile(file);
      }}
      onFiles={(files) => {
        setDropProblem("");
        if (props.onFiles) props.onFiles(files);
        else if (files[0]) props.onFile(files[0]);
      }}
      onTooMany={() => setDropProblem(words.dropOne)}
      lead={(dragging) => (
        <Show
          when={!chosen()}
          fallback={
            <div class="rt-imp-drop-file">
              <FileText size={16} aria-hidden="true" />
              <span class="rt-imp-drop-file-name" title={name()}>
                {name()}
              </span>
              <Show when={(props.fileSize ?? 0) > 0}>
                <span class="rt-imp-drop-file-size">{formatBytes(props.fileSize ?? 0)}</span>
              </Show>
            </div>
          }
        >
          <span class="rt-file-drop-icon" aria-hidden="true">
            <Upload size={18} />
          </span>
          <p class="rt-file-drop-lead">
            <Show
              when={dragging()}
              fallback={
                <>
                  <strong class="rt-imp-drop-click">{words.dropAction}</strong>
                  <strong class="rt-imp-drop-tap">{words.choose}</strong>
                  <span class="rt-imp-drop-rest">
                    {" "}
                    {props.multiple ? words.dropRestMultiple : words.dropRest}
                  </span>
                </>
              }
            >
              <strong>{words.dropActive}</strong>
            </Show>
          </p>
          <p id={hintId} class="rt-file-drop-meta">
            {formatLine()}
          </p>
        </Show>
      )}
    >
      <Show when={busy()}>
        <div class="rt-imp-drop-progress" role="status">
          <Progress
            label={
              props.state === "uploading"
                ? words.uploading(shownName(props.fileName ?? ""))
                : words.reading(shownName(props.fileName ?? ""))
            }
            value={null}
          />
        </div>
      </Show>
      <Show when={problem()}>
        <FieldError id={errorId}>{problem()}</FieldError>
      </Show>
    </FileField>
  );
}
