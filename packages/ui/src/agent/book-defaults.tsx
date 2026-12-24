import type { JSX } from "solid-js";
import { RadioField, type RadioItem } from "../radio-field";

export type QuickBookBasis = "cash" | "accrual";
export type QuickBookCurrency = "USD" | "EUR" | "GBP";
export type QuickBookTemplateId = "sole-proprietor" | "s-corporation" | "partnership" | "generic";

export interface QuickBookChoices {
  readonly basis: QuickBookBasis;
  readonly currency: QuickBookCurrency;
  readonly templateId: QuickBookTemplateId;
}

export const DEFAULT_QUICK_BOOK_CHOICES: QuickBookChoices = {
  basis: "cash",
  currency: "USD",
  templateId: "sole-proprietor",
};

const BASIS_ITEMS: readonly RadioItem[] = [
  { value: "cash", label: "Cash", hint: "Income and expenses count when money moves." },
  { value: "accrual", label: "Accrual", hint: "Income and expenses count when earned or billed." },
];

const TEMPLATE_ITEMS: readonly RadioItem[] = [
  { value: "sole-proprietor", label: "Sole proprietor or single-member LLC" },
  { value: "s-corporation", label: "S corporation" },
  { value: "partnership", label: "Partnership or multi-member LLC" },
  { value: "generic", label: "Other business" },
];

const CURRENCY_ITEMS: readonly RadioItem[] = [
  { value: "USD", label: "US dollars (USD)" },
  { value: "EUR", label: "Euros (EUR)" },
  { value: "GBP", label: "British pounds (GBP)" },
];

const TEMPLATE_SHORT: Readonly<Record<QuickBookTemplateId, string>> = {
  "sole-proprietor": "Sole proprietor",
  "s-corporation": "S corporation",
  partnership: "Partnership",
  generic: "Other business",
};

const CURRENCY_SHORT: Readonly<Record<QuickBookCurrency, string>> = {
  USD: "US dollars",
  EUR: "Euros",
  GBP: "British pounds",
};

/** Plain-English summary of the selected book defaults, with no middle-dot separators. */
export function quickBookSummary(choices: QuickBookChoices): string {
  const basis = choices.basis === "accrual" ? "Accrual basis" : "Cash basis";
  const currency = CURRENCY_SHORT[choices.currency];
  if (choices.templateId === "sole-proprietor") {
    return `${basis}, ${currency}`;
  }
  return `${basis}, ${TEMPLATE_SHORT[choices.templateId]}, ${currency}`;
}

export interface QuickBookDefaultsProps {
  readonly value: QuickBookChoices;
  readonly onChange: (next: QuickBookChoices) => void;
  readonly disabled?: boolean | undefined;
}

/** Compact Ark UI accounting defaults editor opened on demand from business creation. */
export function QuickBookDefaults(props: QuickBookDefaultsProps): JSX.Element {
  return (
    <div class="rt-book-defaults-panel">
      <RadioField
        label="Accounting method"
        items={BASIS_ITEMS}
        value={props.value.basis}
        disabled={props.disabled}
        onChange={(basis) => props.onChange({ ...props.value, basis: basis as QuickBookBasis })}
      />
      <RadioField
        label="Business type"
        items={TEMPLATE_ITEMS}
        value={props.value.templateId}
        disabled={props.disabled}
        onChange={(templateId) =>
          props.onChange({ ...props.value, templateId: templateId as QuickBookTemplateId })
        }
      />
      <RadioField
        label="Currency"
        items={CURRENCY_ITEMS}
        value={props.value.currency}
        disabled={props.disabled}
        onChange={(currency) =>
          props.onChange({ ...props.value, currency: currency as QuickBookCurrency })
        }
      />
    </div>
  );
}
