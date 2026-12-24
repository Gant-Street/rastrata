import type { JSX } from "solid-js";
import { UiLink } from "../kit/link";
import { Notice } from "../notice";
import { words } from "./words";

/** In place of the worksheet, for a business whose form Rastrata has none for (a C corporation, a nonprofit):
 * which form it is, and where the figures its return is prepared from are. */
export function NoTaxWorksheet(props: {
  /** The form the business files: "Form 1120". */
  form: string;
  /** Why, as the service says it. */
  message: string;
  /** The export tab, where the CPA packet is. */
  href: string;
  /** Draws a link the way the application navigates (through its router). */
  link?: (props: { readonly href: string; readonly children: JSX.Element }) => JSX.Element;
}): JSX.Element {
  return (
    <Notice title={words.noWorksheetTitle(props.form)} tone="calm">
      <p>
        {props.message}{" "}
        {props.link ? (
          props.link({ href: props.href, children: words.noWorksheetLink })
        ) : (
          <UiLink href={props.href}>{words.noWorksheetLink}</UiLink>
        )}
      </p>
    </Notice>
  );
}
