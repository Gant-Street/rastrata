import type { JSX } from "solid-js";
import { buttonAttrs } from "../button";
import { UiLink } from "../kit/link";
import { Notice } from "../notice";
import { words } from "./words";

/** What a screen says when the books it works on are not set up yet. It is not an error: nothing failed, there is
 * just nothing to show, and the way forward is the one button that sets the books up. */
export function NoBook(props: { href?: string | undefined }): JSX.Element {
  return (
    <Notice title={words.noBookTitle} tone="info" role="status">
      <UiLink {...buttonAttrs({ variant: "primary" })} href={props.href ?? "/"}>
        {words.noBookLink}
      </UiLink>
    </Notice>
  );
}
