// biome-ignore-all lint/a11y/noRedundantRoles: on a phone each row is laid out as a block, and a table whose elements are not laid out as a table stops being read as one in Safari and older Chromium; the roles are said outright to keep it one
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Index,
  onCleanup,
  Show,
  type Accessor,
  type JSX,
} from "solid-js";
import { CheckField } from "../accounting-controls";
import { Button } from "../button";
import { Money } from "../money";
import { Notice, Status } from "../notice";
import { Segment } from "../segment";
import { IssueList } from "./issues";
import { SelectField } from "../select-field";
import type { ChartStepView, MappingChoiceView, XeroAccountView } from "./xero-types";
import { ColumnsRead, FileChoice, SkipUnreadable } from "./xero-file";
import { xeroWords as words } from "./xero-words";
import { scrollEdges } from "../scroll-edges";

type GroupKey = "decide" | "likely" | "certain" | "left";
const GROUP_KEYS: readonly GroupKey[] = ["decide", "likely", "certain", "left"];

/** Which group a row belongs to. It depends on what the file and the saved mapping say, never on
 * what the person has chosen in this sitting, so a row does not move while it is being decided. */
function groupOf(row: XeroAccountView): GroupKey {
  if (row.skip) return "left";
  if (row.confidence === "check" || row.confidence === "none") return "decide";
  return row.confidence === "likely" ? "likely" : "certain";
}

const GROUP_NAMES: Readonly<Record<GroupKey, string>> = {
  decide: words.groupDecide,
  likely: words.groupLikely,
  certain: words.groupCertain,
  left: words.groupLeftOut,
};

/** How sure the match is, and why in grey under it. A row whose suggestion says what to do (under its name) says
 * why there already ("Nothing in your books resembles it…"), so its grey line is left off. */
function ConfidenceTag(props: { row: XeroAccountView; hinted: boolean }): JSX.Element {
  const needsReview = () => props.row.confidence === "check" || props.row.confidence === "none";
  return (
    <>
      <Show
        when={needsReview()}
        fallback={<span class="rt-xero-confidence">{words.confidence[props.row.confidence]}</span>}
      >
        <Status tone="review">{words.confidence[props.row.confidence]}</Status>
      </Show>
      <Show when={!props.hinted}>
        {" "}
        <small>{words.basis[props.row.basis]}</small>
      </Show>
    </>
  );
}

function AccountRow(props: {
  row: Accessor<XeroAccountView>;
  choices: readonly MappingChoiceView[];
  onChoose: (value: string) => void;
}): JSX.Element {
  const row = props.row;
  const options = () => {
    const possible = new Set(row().candidates.map((candidate) => candidate.value));
    return [
      {
        value: "",
        label: row().mapsTo
          ? `${row().mapsTo} (${words.confidence[row().confidence].toLowerCase()})`
          : words.autoChoice,
      },
      { value: "skip", label: words.skipChoice },
      ...row().candidates.map((candidate) => ({
        value: candidate.value,
        label: words.possibleChoice(candidate.label),
      })),
      ...props.choices.filter((choice) => !possible.has(choice.value)),
    ];
  };
  /** The row's suggestion says what to do and why, so the grey reason beside its status would say it twice. */
  const hinted = () => Boolean(row().suggestion) && row().value === "";
  // What to do about the row: shown under its name, and on a phone under its picker (one of the two is shown).
  const hint = (where: "beside" | "under") => (
    <>
      <Show when={row().suggestion && row().value === ""}>
        <small class={`rt-xero-hint-${where}`}>
          <bdi>{row().suggestion}</bdi>
        </small>
      </Show>
      <For each={row().problems}>
        {(problem) => (
          <small class={`rt-xero-hint-${where}`}>
            <bdi>{problem}</bdi>
          </small>
        )}
      </For>
    </>
  );
  return (
    <tr role="row">
      <th scope="row" role="rowheader">
        <bdi>{row().code}</bdi>
      </th>
      <td role="cell" class="rt-xero-name">
        <bdi>{row().name}</bdi>{" "}
        <small>
          <bdi>{row().type}</bdi>
          <Show when={row().tags.length > 0}>
            {", "}
            <For each={row().tags}>
              {(tag, index) => (
                <>
                  {index() > 0 ? ", " : ""}
                  {tag === "archived"
                    ? words.archivedTag
                    : tag === "system"
                      ? words.systemTag
                      : words.bankTag}
                </>
              )}
            </For>
          </Show>
        </small>
        <Show when={row().balance !== null}>
          <small>
            <Money value={row().balance as string} />
          </small>
        </Show>
        {hint("beside")}
      </td>
      <td role="cell" class="rt-xero-pick">
        <SelectField
          class="rt-row-select"
          label={words.chooseFor(row().code)}
          hideLabel
          value={row().value}
          items={options()}
          onChange={props.onChoose}
        />
        {hint("under")}
      </td>
      {/* Once the person has answered, the row says only that: no orange cell, and no second word for it. */}
      <td role="cell" class="rt-xero-how">
        <Show when={row().value === ""} fallback={<small>{words.decidedTag}</small>}>
          <ConfidenceTag row={row()} hinted={hinted()} />
        </Show>
      </td>
    </tr>
  );
}

/** Xero's accounts in one table, under a segment of the groups that have any: what needs a decision, the
 * likely matches, the certain ones, and those left out on purpose. It opens on the first group with work in
 * it; which group is shown afterwards is the person's. A row's group depends only on the file and the saved
 * mapping, so a row does not leave the table while it is being decided. */
function GroupedAccounts(props: {
  step: ChartStepView;
  rows: readonly XeroAccountView[];
}): JSX.Element {
  const present = createMemo(() =>
    GROUP_KEYS.filter((key) => props.rows.some((row) => groupOf(row) === key)),
  );
  const [chosen, setChosen] = createSignal<GroupKey | null>(null);
  // Four long names do not fit a phone side by side: below 40rem (the styles' phone width) the groups are a
  // list to choose from. The width is read as the table is made, so the first draw is the right one.
  const narrowQuery =
    typeof window !== "undefined" && window.matchMedia
      ? window.matchMedia("(max-width: 40rem)")
      : undefined;
  const [narrow, setNarrow] = createSignal(narrowQuery?.matches ?? false);
  if (narrowQuery) {
    const change = (event: MediaQueryListEvent) => setNarrow(event.matches);
    narrowQuery.addEventListener("change", change);
    onCleanup(() => narrowQuery.removeEventListener("change", change));
  }
  const shown = (): GroupKey => {
    const pick = chosen();
    return pick !== null && present().includes(pick) ? pick : (present()[0] ?? "decide");
  };
  // The row objects are made again whenever a choice changes; the table keeps its rows by position, so a
  // choice keeps the focus.
  const rows = () => props.rows.filter((row) => groupOf(row) === shown());
  const label = (key: GroupKey) => {
    const inGroup = props.rows.filter((row) => groupOf(row) === key);
    return words.groupSummary(
      GROUP_NAMES[key],
      inGroup.length,
      inGroup.filter((row) => row.value !== "").length,
    );
  };
  return (
    <Show when={present().length > 0}>
      <Show when={present().length > 1} fallback={<p class="rt-xero-group">{label(shown())}</p>}>
        <Show
          when={narrow()}
          fallback={
            <div class="rt-xero-groups">
              <Segment
                label={words.chartTitle}
                value={shown()}
                options={present().map((key) => ({ value: key, label: label(key) }))}
                onChange={setChosen}
              />
            </div>
          }
        >
          <SelectField
            class="rt-xero-groups-narrow"
            label={words.chartTitle}
            hideLabel
            value={shown()}
            items={present().map((key) => ({ value: key, label: label(key) }))}
            onChange={(value) => setChosen(value as GroupKey)}
          />
        </Show>
      </Show>
      <section
        class="rt-table-scroll"
        tabindex="0"
        aria-label={GROUP_NAMES[shown()]}
        ref={scrollEdges}
      >
        {/* On a phone each account is a block (xero.css): its code and name with how sure the match is beside
            them, then its picker across the width, then what to do about it. The roles are said outright
            because the table is then not laid out as one. */}
        <table class="rt-table rt-xero-table rt-xero-mapping" role="table">
          <caption class="rt-sr-only">{GROUP_NAMES[shown()]}</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                {words.colXeroCode}
              </th>
              <th scope="col" role="columnheader">
                {words.colXeroName}
              </th>
              <th scope="col" role="columnheader">
                {words.colMapsTo}
              </th>
              <th scope="col" role="columnheader">
                {words.colHow}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <Index each={rows()}>
              {(row) => (
                <AccountRow
                  row={row}
                  choices={props.step.choices}
                  onChoose={(value) => props.step.onChoose(row().code, value)}
                />
              )}
            </Index>
          </tbody>
        </table>
      </section>
    </Show>
  );
}

/** Step one: Xero's chart of accounts, matched to the book's. The file is read and every account is
 * shown with how sure the match is; what needs a decision comes first. Nothing is kept until the
 * person chooses to keep the mapping. */
export function ChartStep(props: { step: ChartStepView }): JSX.Element {
  const uid = createUniqueId();
  const step = () => props.step;
  return (
    <section class="rt-shadow-step" aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`}>{words.chartTitle}</h2>
      <FileChoice step={step()} label={words.chartKind} />
      <p class="rt-hint">{words.chartIntro}</p>
      <Show when={step().preview}>
        {(preview) => (
          <>
            <ColumnsRead columns={preview().columns} required={["code", "name", "type"]} />
            <IssueList issues={preview().issues} titles={words.fileIssues} />
            <GroupedAccounts step={step()} rows={preview().rows} />
            <Show when={preview().source === "file"}>
              <CheckField
                label={words.acceptLikely}
                checked={step().acceptLikely}
                onChange={(checked) => step().onAcceptLikely(checked)}
              />
              <SkipUnreadable keep={step().keep} />
            </Show>
            <Show when={step().keep.error}>
              <Notice title={words.requestFailed} tone="error" role="alert">
                {step().keep.error}
              </Notice>
            </Show>
            <div class="rt-shadow-actions">
              <Button
                label={words.keepMapping}
                pendingLabel={words.keepingMapping}
                pending={step().keep.pending}
                disabled={!step().keep.canKeep}
                onClick={() => step().keep.onKeep()}
              />
            </div>
            <Show when={step().keep.message}>
              <p role="status" class="rt-xero-status">
                {step().keep.message}
              </p>
            </Show>
          </>
        )}
      </Show>
    </section>
  );
}
