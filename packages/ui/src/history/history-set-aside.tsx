import type { JSX } from "solid-js";
import { formatCount } from "../format";
import { UiLink } from "../kit/link";
import { Notice } from "../notice";
import { historyWords as w } from "./words";

/** After an import: how many transactions that were waiting for review these entries already include, and the way to
 * them. They were set aside without being asked about, so it is said. */
export function HistorySetAside(props: {
  count: number;
  href: string;
  /** Draws a link the way the application navigates (through its router). */
  link?: (props: { readonly href: string; readonly children: JSX.Element }) => JSX.Element;
}): JSX.Element {
  return (
    <Notice title={w.setAside(props.count, formatCount(props.count))} tone="calm" role="status">
      <p>
        {w.setAsideDetail}{" "}
        {props.link ? (
          props.link({ href: props.href, children: w.setAsideLink })
        ) : (
          <UiLink href={props.href}>{w.setAsideLink}</UiLink>
        )}
      </p>
    </Notice>
  );
}
