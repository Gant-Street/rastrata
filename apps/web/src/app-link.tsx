import { browserKeeps, callHandler, isSiteAddress, LINK_HANDLERS } from "@rastrata/ui";
import { useRouter } from "@tanstack/solid-router";
import { type JSX, splitProps } from "solid-js";

type Router = ReturnType<typeof useRouter>;

/** Whether the router draws a page at `pathname` itself. The server answers the rest of the site (the
 * sign-in page at `/start`, `/auth/…`, a file under `/v1/…`), so those are loaded as documents. */
export function routerDraws(router: Pick<Router, "getMatchedRoutes">, pathname: string): boolean {
  const [, params, found] = router.getMatchedRoutes(pathname);
  return found !== undefined && (found.path === "/" || params["**"] === undefined);
}

/** Goes to an address the way a link does: inside the application when it can, with the page the router
 * opens, and as a document load when the address is another site's or the server's. The same page with
 * another query (a Search result for `/inbox?item=…` while the Inbox is open) is opened again by the shell
 * when the router has the new address (router.tsx), so the screen reads its query afresh. */
export function goTo(router: Router, address: string): void {
  const target = new URL(address, window.location.origin);
  if (target.origin !== window.location.origin || !routerDraws(router, target.pathname)) {
    window.location.assign(address);
    return;
  }
  router.history.push(`${target.pathname}${target.search}${target.hash}`);
}

/** `goTo` for the router the component is in. */
export function useGoTo(): (address: string) => void {
  const router = useRouter();
  return (address) => goTo(router, address);
}

let intent: ((address: string) => void) | null = null;
/** What to do when a link is pointed at, pressed or focused: the router's page has the file of the screen it opens fetched (router.tsx). */
export function onIntent(wanted: (address: string) => void): void {
  intent = wanted;
}
/** Tells the page a link to `address` is about to be followed (see `onIntent`). */
export function intendTo(address: string): void {
  intent?.(address);
}

/** A link between pages of the application. It is an ordinary anchor (so a new tab, a copied address and
 * a screen reader's list of links all work) that goes through the router when it is simply clicked. The
 * shared components draw `UiLink`, which does the same through the `LinkProvider` the shell puts round the
 * page. */
export function AppLink(
  props: Omit<JSX.AnchorHTMLAttributes<HTMLAnchorElement>, "onClick" | "href"> & {
    href: string;
    current?: "page" | "true" | undefined;
    /** Runs first, whatever the click turns out to be (the navigation puts its open list away). */
    onClick?: ((event: MouseEvent) => void) | undefined;
  },
): JSX.Element {
  const go = useGoTo();
  const [own, given, rest] = splitProps(
    props,
    ["href", "current", "onClick", "children"],
    LINK_HANDLERS,
  );
  const routed = () =>
    isSiteAddress(own.href) &&
    rest.download === undefined &&
    (rest.target === undefined || rest.target === "_self");
  const wanted = () => {
    if (routed()) intendTo(own.href);
  };
  const external = () => /^https?:\/\//i.test(own.href) && !isSiteAddress(own.href);
  return (
    <a
      {...rest}
      href={own.href}
      target={rest.target ?? (external() ? "_blank" : undefined)}
      rel={rest.rel ?? (external() ? "noopener noreferrer" : undefined)}
      aria-current={own.current}
      // A menu's item props (the phone menu's) bring their own handlers: they run, then the link's.
      onPointerEnter={(event) => {
        callHandler(given.onPointerEnter, event);
        wanted();
      }}
      onPointerDown={(event) => {
        callHandler(given.onPointerDown, event);
        wanted();
      }}
      onFocus={(event) => {
        callHandler(given.onFocus, event);
        wanted();
      }}
      onClick={(event) => {
        own.onClick?.(event);
        if (!routed() || browserKeeps(event)) return;
        event.preventDefault();
        go(own.href);
      }}
    >
      {own.children}
    </a>
  );
}
