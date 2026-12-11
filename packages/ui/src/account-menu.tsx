import { Menu as ArkMenu } from "@ark-ui/solid/menu";
import { SegmentGroup } from "@ark-ui/solid/segment-group";
import { createSignal, Index, type JSX, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { LogOut, Monitor, Moon, Sun, User } from "./icons";
import { shellWords } from "./shell-words";

export type AccountTheme = "light" | "system" | "dark";

export interface AccountBilling {
  readonly title: string;
  readonly meta: string;
  readonly cta: string;
  readonly attention?: boolean;
  readonly onOpen: () => void;
}

/** "EL" for eric.lawson@, eric_lawson@ or eric-lawson@; "E" for eric@; "" when the address gives no letter. */
export function accountInitials(email: string | undefined): string {
  const local = (email ?? "").split("@")[0] ?? "";
  return local
    .split(/[._-]+/)
    .filter((part) => part.length > 0)
    .slice(0, 2)
    .map((part) => part.charAt(0).toLocaleUpperCase("en-US"))
    .join("");
}

const themeIcons: Record<AccountTheme, typeof Sun> = {
  light: Sun,
  system: Monitor,
  dark: Moon,
};

/** Keys the theme row keeps to itself, so the menu (which moves its highlight with them) does not take them from the
 * radio buttons. Escape and Tab still reach the menu. */
const ROW_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  " ",
  "Enter",
]);

/**
 * The person's own menu at the far end of the header: who is signed in and as what, their account, the theme, and
 * the way out. The trigger is their initials on an ink square (a person icon when no address is known). It is Ark's
 * menu: Account is a link to the account's own page (its passkeys, signing out of every browser, deleting it), on a
 * service where people sign in with accounts; the theme is a row of three segments that switches at once and leaves
 * the menu open; Sign out is the last item.
 */
export function AccountMenu(props: {
  /** The signed-in person's address. */
  email?: string | undefined;
  /** Their role in the open workspace ("Owner"). */
  role?: string | undefined;
  /** What to say about who can use this service when there is no address ("Signed in as the owner"). */
  note?: string | undefined;
  /** The account's own page (passkeys, signing out of every browser, deleting the account): only where people sign in
   * with accounts. With none, there is no Account item. */
  accountHref?: string | undefined;
  /** Quiet single-line trial or billing status row for the billing owner (primary path on phones). */
  billing?: AccountBilling | undefined;
  theme: AccountTheme;
  onTheme: (theme: AccountTheme) => void;
  /** With none, there is no Sign out. */
  onSignOut?: (() => void) | undefined;
  /** Start open (stories and tests). */
  defaultOpen?: boolean | undefined;
}): JSX.Element {
  const words = shellWords.account;
  const [open, setOpen] = createSignal(props.defaultOpen ?? false);
  const initials = () => accountInitials(props.email);
  const themes: readonly { value: AccountTheme; label: string }[] = [
    { value: "light", label: words.light },
    { value: "system", label: words.system },
    { value: "dark", label: words.dark },
  ];

  return (
    <ArkMenu.Root
      loopFocus
      lazyMount
      unmountOnExit
      positioning={{ strategy: "fixed", placement: "bottom-end", gutter: 6, flip: true }}
      open={open()}
      onOpenChange={(detail) => setOpen(detail.open)}
      // The account's page is the sign-in page's, outside the application: the browser loads it.
      navigate={(details) => {
        if (details.href) window.location.assign(details.href);
      }}
      onSelect={(detail) => {
        if (detail.value === "billing") props.billing?.onOpen();
        else if (detail.value === "sign-out") props.onSignOut?.();
      }}
    >
      <ArkMenu.Trigger
        class="rt-account-trigger"
        aria-label={props.email ? words.labelFor(props.email) : words.label}
        title={props.email ?? words.label}
      >
        <Show when={initials()} fallback={<User aria-hidden="true" />}>
          <span aria-hidden="true">{initials()}</span>
        </Show>
      </ArkMenu.Trigger>
      <Portal>
        <ArkMenu.Positioner>
          <ArkMenu.Content class="rt-account-panel rt-theme">
            <Show when={props.email || props.note}>
              <div class="rt-account-identity">
                <Show when={props.email} fallback={<p class="rt-account-note">{props.note}</p>}>
                  <p class="rt-account-email">{props.email}</p>
                  <Show when={props.role}>
                    <p class="rt-account-role">{props.role}</p>
                  </Show>
                </Show>
              </div>
              <ArkMenu.Separator class="rt-account-sep" />
            </Show>
            <Show when={props.accountHref}>
              {(href) => (
                <>
                  <ArkMenu.Item
                    value="account"
                    asChild={(part) => (
                      <a
                        {...(part() as JSX.AnchorHTMLAttributes<HTMLAnchorElement>)}
                        class="rt-account-item"
                        href={href()}
                      >
                        <User aria-hidden="true" />
                        <span>{words.account}</span>
                      </a>
                    )}
                  />
                  <Show when={!props.billing}>
                    <ArkMenu.Separator class="rt-account-sep" />
                  </Show>
                </>
              )}
            </Show>
            <Show when={props.billing}>
              {(billing) => (
                <>
                  <ArkMenu.Item value="billing" class="rt-account-item rt-account-billing-item">
                    <span class="rt-account-billing-copy">
                      <span class="rt-account-billing-title">
                        <Show when={billing().attention}>
                          <span class="rt-account-billing-cell" aria-hidden="true" />
                        </Show>
                        {billing().title}
                      </span>
                      <span class="rt-account-billing-meta">{billing().meta}</span>
                    </span>
                    <span class="rt-account-billing-cta">{billing().cta}</span>
                  </ArkMenu.Item>
                  <ArkMenu.Separator class="rt-account-sep" />
                </>
              )}
            </Show>
            {/* Not an item of the menu: choosing a theme changes it at once and the menu stays open. */}
            <div class="rt-account-theme">
              <SegmentGroup.Root
                class="rt-account-segments"
                orientation="horizontal"
                onKeyDown={(event: KeyboardEvent) => {
                  if (ROW_KEYS.has(event.key)) event.stopPropagation();
                }}
                value={props.theme}
                onValueChange={(detail) => {
                  if (detail.value !== null && detail.value !== props.theme)
                    props.onTheme(detail.value as AccountTheme);
                }}
              >
                <SegmentGroup.Label class="rt-account-theme-label">
                  {words.theme}
                </SegmentGroup.Label>
                <div class="rt-segment rt-account-segment">
                  <SegmentGroup.Indicator />
                  <Index each={themes}>
                    {(choice) => {
                      const Icon = themeIcons[choice().value];
                      return (
                        <SegmentGroup.Item value={choice().value} title={choice().label}>
                          <SegmentGroup.ItemText>
                            <Icon aria-hidden="true" />
                            <span class="rt-sr-only">{choice().label}</span>
                          </SegmentGroup.ItemText>
                          <SegmentGroup.ItemControl />
                          <SegmentGroup.ItemHiddenInput />
                        </SegmentGroup.Item>
                      );
                    }}
                  </Index>
                </div>
              </SegmentGroup.Root>
            </div>
            <Show when={props.onSignOut}>
              <ArkMenu.Separator class="rt-account-sep" />
              <ArkMenu.Item value="sign-out" class="rt-account-item">
                <LogOut aria-hidden="true" />
                <span>{words.signOut}</span>
              </ArkMenu.Item>
            </Show>
          </ArkMenu.Content>
        </ArkMenu.Positioner>
      </Portal>
    </ArkMenu.Root>
  );
}
