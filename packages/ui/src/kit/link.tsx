import { createContext, type JSX, splitProps, useContext } from "solid-js";

/** How the application moves between its pages: `onNavigate` opens an address without loading the document
 * again (the router), and `onIntent` is told when a link is pointed at, pressed or focused, so the screen it
 * opens can be fetched ahead of the click. */
export interface LinkNavigation {
  readonly onNavigate: (href: string) => void;
  readonly onIntent?: ((href: string) => void) | undefined;
}

const LinkContext = createContext<LinkNavigation>();

/** Gives every `UiLink` under it the application's way of moving between pages. Without one (a story, a
 * test of one component) a `UiLink` is an ordinary anchor and the browser follows it. */
export function LinkProvider(props: LinkNavigation & { children: JSX.Element }): JSX.Element {
  const navigation: LinkNavigation = {
    onNavigate: (href) => props.onNavigate(href),
    onIntent: (href) => props.onIntent?.(href),
  };
  return <LinkContext.Provider value={navigation}>{props.children}</LinkContext.Provider>;
}

/** The application's way of moving between pages, when there is one. */
export function useLinkNavigation(): LinkNavigation | undefined {
  return useContext(LinkContext);
}

/** A click the browser keeps for itself: a new tab or window, a download, a selection, or one another
 * handler already used. */
export function browserKeeps(event: MouseEvent): boolean {
  return (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

/** An address on this site written from its root (`/inbox?item=…`): one the application may open itself.
 * Another site, a protocol-relative address, a `#part` of the page and `mailto:` are the browser's. */
export function isSiteAddress(href: string): boolean {
  return href.startsWith("/") && !href.startsWith("//");
}

/** Calls a handler a link was given (Solid's plain or bound form), so that the link's own work adds to it
 * rather than replacing it: a menu's item props (Ark) bring their own pointer and focus handlers. */
export function callHandler<E extends Event>(
  handler: JSX.EventHandlerUnion<HTMLAnchorElement, E> | undefined,
  event: E,
): void {
  if (typeof handler === "function") (handler as (event: E) => void)(event);
  else if (Array.isArray(handler))
    (handler[0] as (data: unknown, event: E) => void)(handler[1], event);
}

/** The handlers a link runs for its own work, after any it was given. */
export const LINK_HANDLERS = ["onPointerEnter", "onPointerDown", "onFocus"] as const;

export type UiLinkProps = Omit<JSX.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string;
};

/**
 * A link between pages. It is a real anchor, so a new tab, a copied address, a download and a screen
 * reader's list of links all work; a plain click on an address of this site goes through the application's
 * `LinkProvider` instead of loading the document again.
 */
export function UiLink(props: UiLinkProps): JSX.Element {
  const navigation = useLinkNavigation();
  const [own, given, rest] = splitProps(props, ["href", "onClick", "children"], LINK_HANDLERS);
  // A download, a link that names a window and an address off the site are left to the browser.
  const routed = () =>
    navigation !== undefined &&
    isSiteAddress(own.href) &&
    rest.download === undefined &&
    (rest.target === undefined || rest.target === "_self");
  const intent = () => {
    if (routed()) navigation?.onIntent?.(own.href);
  };
  return (
    <a
      {...rest}
      href={own.href}
      onPointerEnter={(event) => {
        callHandler(given.onPointerEnter, event);
        intent();
      }}
      onPointerDown={(event) => {
        callHandler(given.onPointerDown, event);
        intent();
      }}
      onFocus={(event) => {
        callHandler(given.onFocus, event);
        intent();
      }}
      onClick={(event) => {
        // The link's own handler runs first, whatever the click turns out to be; one that prevents the default keeps the click.
        callHandler(own.onClick, event);
        if (!routed() || browserKeeps(event)) return;
        event.preventDefault();
        navigation?.onNavigate(own.href);
      }}
    >
      {own.children}
    </a>
  );
}
