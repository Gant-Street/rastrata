import type { JSX } from "solid-js";
import { buttonAttrs } from "../button";
import { formatDate } from "../format";
import { UiLink } from "../kit/link";
import type { ButtonLinkProps } from "../settings/button-link";
import { historyWords } from "./words";

const w = historyWords.handoff;

/** Quiet single-line next-step strip under the years ledger: hand off to live banks, Stripe, Ramp, or
 * statements without competing visually with the years table above. Every way in is the same kind of button, so
 * they sit as an even row (and an even grid on a phone). */
export function HistoryHandoff(props: {
  lastEntryDate: string | null;
  primary?: boolean | undefined;
  bankHref?: string | undefined;
  stripeHref?: string | undefined;
  rampHref?: string | undefined;
  importHref?: string | undefined;
  reviewHref?: string | undefined;
  bankConnected?: boolean | undefined;
  stripeConnected?: boolean | undefined;
  rampConnected?: boolean | undefined;
  link?: (props: ButtonLinkProps) => JSX.Element;
}): JSX.Element {
  const anyConnected = () =>
    Boolean(props.bankConnected || props.stripeConnected || props.rampConnected);
  const items = () => {
    const list: { href: string; label: string; variant: "primary" | "secondary" }[] = [];
    if (anyConnected()) {
      list.push({
        href: props.reviewHref ?? "/inbox",
        label: w.reviewTransactions,
        variant: props.primary ? "primary" : "secondary",
      });
    }
    if (!props.bankConnected) {
      list.push({
        href: props.bankHref ?? "/settings/bank-accounts",
        label: w.connectBank,
        variant: !anyConnected() && props.primary ? "primary" : "secondary",
      });
    }
    if (!props.stripeConnected) {
      list.push({
        href: props.stripeHref ?? "/settings/stripe",
        label: w.connectStripe,
        variant: "secondary",
      });
    }
    if (props.rampHref && !props.rampConnected) {
      list.push({
        href: props.rampHref,
        label: w.connectRamp,
        variant: "secondary",
      });
    }
    list.push({
      href: props.importHref ?? "/import",
      label: w.importStatement,
      variant: "secondary",
    });
    return list;
  };
  return (
    <div class="rt-history-handoff">
      <p>
        {anyConnected()
          ? w.connectedBody
          : w.body(props.lastEntryDate ? formatDate(props.lastEntryDate) : null)}
      </p>
      <div class="rt-history-handoff-actions">
        {items().map((item) => {
          const attrs = buttonAttrs({ variant: item.variant, size: "sm" });
          return props.link ? (
            props.link({ ...attrs, href: item.href, children: item.label })
          ) : (
            <UiLink {...attrs} href={item.href}>
              {item.label}
            </UiLink>
          );
        })}
      </div>
    </div>
  );
}
