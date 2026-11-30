import { createSignal, type JSX, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";

/** Portals floating overlays to document.body at rest, or to the enclosing modal Dialog's content
 * element (`[data-scope="dialog"][data-part="content"]`) when mounted inside a Dialog so Zag's
 * aria-hidden, focus-trap and outside-click layers keep portaled selects, calendars, comboboxes
 * and menus reachable by assistive technology and clicks. Inspects the mounted DOM rather than
 * context so callers that construct form JSX before `<Dialog>` work identically. */
export function FloatingPortal(props: { children: JSX.Element }): JSX.Element {
  const [mount, setMount] = createSignal<HTMLElement | undefined>(undefined);
  let anchor: HTMLSpanElement | undefined;
  onMount(() => {
    const dialog = anchor?.closest<HTMLElement>('[data-scope="dialog"][data-part="content"]');
    setMount(dialog ?? document.body);
  });
  return (
    <>
      <span ref={anchor} hidden aria-hidden="true" style={{ display: "none" }} />
      <Show when={mount()} keyed>
        {(target) => <Portal mount={target}>{props.children}</Portal>}
      </Show>
    </>
  );
}
