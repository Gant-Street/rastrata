import type { JSX } from "solid-js";
import { buttonAttrs } from "../button";
import { formatDate } from "../format";
import type { ButtonLinkProps } from "../settings/button-link";
import { historyWords } from "./words";

const w = historyWords.handoff;

/** Quiet single-line next-step strip under the years ledger: hand off to live banks, Stripe, or
 * statements without competing visually with the years table above. */
export function HistoryHandoff(props: {
  lastEntryDate: string | null;
  primary?: boolean | undefined;
  bankHref?: string | undefined;
  stripeHref?: string | undefined;
  importHref?: string | undefined;
  link?: (props: ButtonLinkProps) => JSX.Element;
}): JSX.Element {
  const items = () => [
    {
      href: props.bankHref ?? "/settings/bank-accounts",
      label: w.connectBank,
      variant: props.primary ? ("primary" as const) : ("secondary" as const),
    },
    {
      href: props.stripeHref ?? "/settings/stripe",
      label: w.connectStripe,
      variant: "quiet" as const,
    },
    {
      href: props.importHref ?? "/import",
      label: w.importStatement,
      variant: "quiet" as const,
    },
  ];
  return (
    <div class="rt-history-handoff">
      <p>{w.body(props.lastEntryDate ? formatDate(props.lastEntryDate) : null)}</p>
      <div class="rt-history-handoff-actions">
        {items().map((item) => {
          const attrs = buttonAttrs({ variant: item.variant, size: "sm" });
          return props.link ? (
            props.link({ ...attrs, href: item.href, children: item.label })
          ) : (
            <a {...attrs} href={item.href}>
              {item.label}
            </a>
          );
        })}
      </div>
    </div>
  );
}
