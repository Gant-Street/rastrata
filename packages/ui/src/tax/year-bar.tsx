import { createMemo, type JSX, Show } from "solid-js";
import { SelectField } from "../select-field";
import { words } from "./words";

/** The row of choices over a tax tool: the year on the left with the choices that go with the tool (the
 * form and the meals on the worksheet, the periods on sales tax), and on the right the one Export menu
 * that holds the tool's downloads. The year is chosen from the years whose IRS forms and rules were
 * verified; the service says which. A tax year is a calendar year, so its dates are not said. */
export function TaxYearBar(props: {
  years: readonly number[];
  year: number;
  onYear: (year: number) => void;
  disabled?: boolean | undefined;
  children?: JSX.Element;
  /** The tool's downloads: one Export menu, at the end of the row. */
  actions?: JSX.Element;
}) {
  const items = createMemo(() =>
    props.years.map((year) => ({ label: String(year), value: String(year) })),
  );
  return (
    <div class="rt-tax-yearbar">
      <div class="rt-tax-yearbar-controls">
        <SelectField
          label={words.yearLabel}
          items={items()}
          value={String(props.year)}
          disabled={props.disabled ?? false}
          onChange={(value) => {
            const year = Number(value);
            if (Number.isInteger(year) && year !== props.year) props.onYear(year);
          }}
        />
        {props.children}
      </div>
      <Show when={props.actions}>
        <div class="rt-tax-yearbar-actions">{props.actions}</div>
      </Show>
    </div>
  );
}
