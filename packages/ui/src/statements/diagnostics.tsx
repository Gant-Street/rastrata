import { createSignal, createUniqueId, For, Show } from "solid-js";
import { Button } from "../button";
import { TriangleAlert } from "../icons";
import { safeText } from "./format";
import type { Diagnostic } from "./types";
import { rowProblem, words } from "./words";

const COLLAPSED = 6;
const ORDER: readonly Diagnostic["severity"][] = ["error", "warning", "info"];

/** Everything the reader noticed in the file, errors first, each group under its count ("2 errors", "7 warnings")
 * and each item the row it is about, as a spreadsheet numbers rows, then what is wrong with it. An error also has
 * a red triangle; a warning or a note does not. Messages come from the service already bounded and with any quoted
 * cell made safe; a row's is said plainly (`rowProblem`), and all are shown as plain text. Nothing is drawn when
 * there is nothing to say. */
export function ImportDiagnostics(props: {
  diagnostics: readonly Diagnostic[];
  errors: number;
  warnings: number;
  infos: number;
}) {
  const uid = createUniqueId();
  const [all, setAll] = createSignal(false);
  const sorted = () =>
    ORDER.flatMap((severity) => props.diagnostics.filter((item) => item.severity === severity));
  const shown = () => (all() ? sorted() : sorted().slice(0, COLLAPSED));
  /** The file's own count of each kind, which the list may not hold all of. */
  const total = (severity: Diagnostic["severity"]) =>
    Math.max(
      severity === "error" ? props.errors : severity === "warning" ? props.warnings : props.infos,
      props.diagnostics.filter((item) => item.severity === severity).length,
    );
  const groups = () =>
    ORDER.map((severity) => ({
      severity,
      items: shown().filter((item) => item.severity === severity),
    })).filter((group) => group.items.length > 0);
  const notesOnly = () => props.diagnostics.every((item) => item.severity === "info");
  return (
    <Show when={props.diagnostics.length > 0}>
      <section
        class="rt-imp-problems"
        aria-label={notesOnly() ? words.notesLabel : words.problemsLabel}
      >
        <For each={groups()}>
          {(group) => (
            <div class="rt-imp-problem-group">
              <h3 id={`${uid}-${group.severity}`}>
                {words.severityCount(group.severity, total(group.severity))}
              </h3>
              <ul
                class="rt-imp-problem-list"
                aria-labelledby={`${uid}-${group.severity}`}
                data-facts
              >
                <For each={group.items}>
                  {(item) => (
                    <li data-severity={item.severity}>
                      <Show when={item.severity === "error"}>
                        <TriangleAlert class="rt-imp-problem-icon" aria-hidden="true" />
                      </Show>
                      <span class="rt-imp-problem-text">
                        <Show when={item.row !== undefined}>
                          <strong class="rt-imp-problem-row">
                            {words.row(item.row as number)}
                          </strong>{" "}
                        </Show>
                        {safeText(item.row !== undefined ? rowProblem(item.message) : item.message)}
                      </span>
                    </li>
                  )}
                </For>
              </ul>
            </div>
          )}
        </For>
        <Show when={props.diagnostics.length > COLLAPSED}>
          <Button
            class="rt-imp-text-button"
            label={
              all()
                ? words.showFewer
                : notesOnly()
                  ? words.showAllNotes(props.diagnostics.length)
                  : words.showAll(props.diagnostics.length)
            }
            variant="quiet"
            size="sm"
            aria-expanded={all()}
            onClick={() => setAll(!all())}
          />
        </Show>
      </section>
    </Show>
  );
}
