import { type JSX, Show } from "solid-js";
import { Button, buttonAttrs } from "../button";
import { Dialog, DialogClose } from "../dialog";
import { formatDate, monthName } from "../format";
import { Notice } from "../notice";
import { SelectField } from "../select-field";
import { settingsWords } from "./words";

/** What changing the fiscal year would do, read from the prepared plan. */
export interface YearStartReview {
  readonly firstDate: string;
  readonly lastDate: string;
  readonly years: number;
}

export type YearStartStage = "closed" | "choosing" | "preparing" | "review" | "committing";

const MONTHS = Array.from({ length: 12 }, (_, index) => ({
  value: String(index + 1),
  label: monthName(index + 1),
}));

/** What the two parts of the control are told: where the change stands and what a person does next. */
export interface YearStartProps {
  month: number;
  stage: YearStartStage;
  chosen: number;
  review: YearStartReview | null;
  problem: string;
  /** A request is retained and must be resumed first. */
  blocked?: boolean;
  /** A request was sent and not answered: resume it before making another change. */
  uncertain?: boolean;
  /** Resuming the retained request is in flight. */
  resuming?: boolean;
  /** The month was just changed. */
  changed?: boolean;
  onOpen: () => void;
  onChoose: (month: number) => void;
  onReview: () => void;
  onCommit: () => void;
  onCancel: () => void;
  onResume?: () => void;
}

const w = settingsWords.business.yearStart;
const isUncertain = (props: YearStartProps) => Boolean(props.uncertain || props.blocked);
const isBusy = (props: YearStartProps) =>
  props.stage === "preparing" || props.stage === "committing" || Boolean(props.resuming);

/** The way to change the month fiscal years start in, at the end of the fiscal year's row while that is
 * still possible (until the book has an entry): a button, and a dialog that chooses a month, shows what the
 * calendar becomes, then changes it. Afterwards the row carries no button and the month is a plain fact. */
export function YearStartChange(props: YearStartProps): JSX.Element {
  const reviewing = () => props.stage === "review" || props.stage === "committing";
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        label={w.changeShort}
        aria-label={w.change}
        disabled={isUncertain(props) || isBusy(props)}
        onClick={props.onOpen}
      />
      <Show when={props.stage !== "closed"}>
        <Dialog
          open={true}
          title={w.change}
          description={w.untilFirstEntry}
          onOpenChange={(open) => {
            if (!open && !isBusy(props)) props.onCancel();
          }}
          footer={
            <>
              <DialogClose {...buttonAttrs({ variant: "secondary" })} disabled={isBusy(props)}>
                {w.cancel}
              </DialogClose>
              <Show
                when={reviewing()}
                fallback={
                  <Button
                    variant="primary"
                    label={w.review}
                    pending={props.stage === "preparing"}
                    disabled={isBusy(props) || isUncertain(props) || props.chosen === props.month}
                    onClick={props.onReview}
                  />
                }
              >
                <Button
                  variant="primary"
                  label={w.commit}
                  pending={props.stage === "committing"}
                  disabled={isBusy(props) || isUncertain(props)}
                  onClick={props.onCommit}
                />
              </Show>
            </>
          }
        >
          <div class="rt-stack">
            <Show when={props.problem && !isUncertain(props)}>
              <p role="alert" class="rt-error">
                {props.problem}
              </p>
            </Show>
            <SelectField
              label={w.choose}
              value={String(props.chosen)}
              items={MONTHS}
              disabled={props.stage !== "choosing" || isUncertain(props) || isBusy(props)}
              onChange={(value) => props.onChoose(Number(value))}
            />
            <Show when={props.review}>
              {(review) => (
                <Notice title={w.reviewTitle(monthName(props.chosen))}>
                  {w.reviewBody(
                    formatDate(review().firstDate),
                    formatDate(review().lastDate),
                    review().years,
                  )}
                </Notice>
              )}
            </Show>
          </div>
        </Dialog>
      </Show>
    </>
  );
}

/** What is said under the fiscal year's row: that the month was just changed, or that a change was sent
 * and not answered (with the way to find out). Nothing is drawn when there is nothing to say. */
export function YearStartNote(props: YearStartProps): JSX.Element {
  return (
    <>
      <Show when={props.changed && props.stage === "closed"}>
        <Notice title={w.done(monthName(props.month))} role="status" />
      </Show>
      <Show when={isUncertain(props)}>
        <Notice title={w.uncertainTitle} tone="review" role="status">
          <p>{w.uncertainBody}</p>
          <Show when={props.onResume}>
            <Button
              variant="secondary"
              size="sm"
              label={w.resume}
              pending={props.resuming ?? false}
              pendingLabel={w.resuming}
              onClick={() => props.onResume?.()}
            />
          </Show>
        </Notice>
      </Show>
      <Show when={props.problem && !isUncertain(props) && props.stage === "closed"}>
        <p role="alert" class="rt-error">
          {props.problem}
        </p>
      </Show>
    </>
  );
}

/** Whether the note has anything to say, so a row is not given an empty line under it. */
export function yearStartHasNote(props: YearStartProps): boolean {
  return (
    Boolean(props.changed && props.stage === "closed") ||
    isUncertain(props) ||
    Boolean(props.problem && props.stage === "closed")
  );
}
