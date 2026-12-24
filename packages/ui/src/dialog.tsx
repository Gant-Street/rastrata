import { Dialog as ArkDialog } from "@ark-ui/solid/dialog";
import { Show, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import { buttonAttrs, type ButtonVariant } from "./button";
import { X } from "./icons";
import { useUi } from "./locale";

export type DialogProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Required: it names the dialog for assistive technology. */
  title: JSX.Element;
  description?: JSX.Element;
  /** Inspector action strip directly under the header, pinned above the scrolling body. */
  toolbar?: JSX.Element;
  children?: JSX.Element;
  /** Actions. Put the safe choice first and give it initial focus for consequential dialogs. */
  footer?: JSX.Element;
  /** `alertdialog` for interruptions that need an answer, such as confirming a discard. */
  role?: "dialog" | "alertdialog";
  /** `end` makes a side sheet; `center` is a conventional dialog. */
  placement?: "center" | "end";
  /** Renders a trigger button when the dialog manages its own open state. */
  triggerLabel?: string;
  triggerVariant?: ButtonVariant;
  /** The name of the close button (the X in the header). Default: the kit's "Close". */
  closeLabel?: string;
  /** Whether the header has a close button. Default: yes when `closeLabel` is given, and otherwise yes except for
   * an `alertdialog`, which is answered with one of its own buttons, and a dialog Escape cannot close (a sign-in). */
  closable?: boolean;
  initialFocusEl?: () => HTMLElement | null;
  finalFocusEl?: () => HTMLElement | null;
  /** Whether a click outside the dialog closes it (default true). A form someone has typed into turns it
   * off, so a stray click does not throw the work away; Escape and the buttons still close it. */
  closeOnInteractOutside?: boolean;
  /** Whether Escape closes it (default true). Off only for a dialog that must be answered: a sign-in that
   * stands between the person and everything else. */
  closeOnEscape?: boolean;
  /** Cover the page behind it whole, where nothing of the page may show until the dialog is answered. */
  opaque?: boolean;
  /** A line above the title (the product's name over a sign-in). It is not part of the dialog's name. */
  lead?: JSX.Element;
  /** Render in a portal (default). Turn off only for a dialog nested inside another dialog. */
  portal?: boolean;
  class?: string;
};

/** What a person can reach with Tab, in the order Tab reaches it. */
const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Modal dialog. Ark keeps focus, dismissal and stacking; this owns the look and the copy. Every dialog that is not
 * an `alertdialog` has a close button in its header, as every dialog in the kit's sources does, so the corner a
 * person reaches for is never empty. */
export function Dialog(props: DialogProps) {
  const ui = useUi();
  let content: HTMLElement | undefined;
  const showClose = () =>
    props.closable ??
    (props.closeLabel !== undefined ||
      (props.role !== "alertdialog" && props.closeOnEscape !== false));
  // A dialog that asks for no close button by name gets one by default, and it does not take the focus a dialog
  // opens with: that stays on the first thing under the header (a field, a button), as it was before it had one.
  const firstUnderHeader = (): HTMLElement | null => {
    for (const part of content?.querySelectorAll<HTMLElement>(
      ".rt-dialog-toolbar, .rt-dialog-body, .rt-dialog-actions",
    ) ?? []) {
      const found = part.querySelector<HTMLElement>(TABBABLE);
      if (found) return found;
    }
    return null;
  };
  const initialFocusEl = () =>
    props.initialFocusEl ??
    (props.closeLabel === undefined && showClose() ? firstUnderHeader : undefined);
  const body = () => (
    <>
      <ArkDialog.Backdrop class="rt-backdrop" data-opaque={props.opaque ? "" : undefined} />
      <ArkDialog.Positioner
        class={`rt-positioner${props.placement === "end" ? " rt-inspector-positioner" : ""}`}
      >
        <ArkDialog.Content
          ref={(element: HTMLElement) => {
            content = element;
          }}
          class={[
            "rt-dialog",
            "rt-theme",
            props.placement === "end" && !props.class?.includes("rt-inspector")
              ? "rt-inspector"
              : "",
            props.class ?? "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {/* Each part is read once: the content Show checked is the content shown. Reading a JSX prop again
              would build a second, unseen copy of it whose refs and effects race the one on screen. */}
          <Show when={props.lead}>{(lead) => <div class="rt-dialog-lead">{lead()}</div>}</Show>
          <div class="rt-dialog-header">
            <ArkDialog.Title>{props.title}</ArkDialog.Title>
            <Show when={showClose()}>
              <ArkDialog.CloseTrigger
                {...buttonAttrs({ variant: "quiet", iconOnly: true })}
                aria-label={props.closeLabel ?? ui.messages.dialog.close}
              >
                <X aria-hidden="true" />
              </ArkDialog.CloseTrigger>
            </Show>
          </div>
          <Show when={props.description}>
            {(description) => <ArkDialog.Description>{description()}</ArkDialog.Description>}
          </Show>
          <Show when={props.toolbar}>
            {(toolbar) => <div class="rt-dialog-toolbar">{toolbar()}</div>}
          </Show>
          <Show when={props.children}>
            {(children) => <div class="rt-dialog-body rt-stack">{children()}</div>}
          </Show>
          <Show when={props.footer}>
            {(footer) => <div class="rt-dialog-actions">{footer()}</div>}
          </Show>
        </ArkDialog.Content>
      </ArkDialog.Positioner>
    </>
  );
  return (
    <ArkDialog.Root
      {...(props.role ? { role: props.role } : {})}
      {...(props.open !== undefined ? { open: props.open } : {})}
      {...(props.defaultOpen !== undefined ? { defaultOpen: props.defaultOpen } : {})}
      {...(initialFocusEl() ? { initialFocusEl: initialFocusEl() } : {})}
      {...(props.finalFocusEl ? { finalFocusEl: props.finalFocusEl } : {})}
      {...(props.closeOnInteractOutside !== undefined
        ? { closeOnInteractOutside: props.closeOnInteractOutside }
        : {})}
      {...(props.closeOnEscape !== undefined ? { closeOnEscape: props.closeOnEscape } : {})}
      lazyMount
      unmountOnExit
      onOpenChange={(detail) => props.onOpenChange?.(detail.open)}
    >
      <Show when={props.triggerLabel}>
        <ArkDialog.Trigger {...buttonAttrs({ variant: props.triggerVariant ?? "primary" })}>
          {props.triggerLabel}
        </ArkDialog.Trigger>
      </Show>
      <Show when={props.portal !== false} fallback={body()}>
        <Portal>{body()}</Portal>
      </Show>
    </ArkDialog.Root>
  );
}

/** Close the nearest dialog. Use it for the safe, non-destructive action. */
export const DialogClose = ArkDialog.CloseTrigger;
