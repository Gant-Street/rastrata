import type { ComponentProps } from "solid-js";
import { AccountPicker as SharedAccountPicker, SelectField } from "../src";
import { accounts } from "./accounts";
export { accounts } from "./accounts";
export { CheckField, CalendarField, InlineHelp } from "../src";
export function AccountPicker(props: Omit<ComponentProps<typeof SharedAccountPicker>, "accounts">) {
  return <SharedAccountPicker {...props} accounts={accounts} />;
}

export const currencies = [
  { label: "US dollar (USD)", value: "USD" },
  { label: "Euro (EUR)", value: "EUR" },
  { label: "Japanese yen (JPY)", value: "JPY" },
];
export function CurrencySelect() {
  return (
    <SelectField
      label="Currency"
      items={currencies}
      defaultValue="USD"
      placeholder="Select currency"
    />
  );
}
