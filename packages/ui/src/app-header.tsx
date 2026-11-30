import { type JSX, Show } from "solid-js";

/**
 * The application's header: the wordmark and, beside it, the name of the book (so you always know which
 * one this is), then the navigation, and at the far end the person's own menu, all above one heavy rule.
 * The application passes its own wordmark link (the router's), the navigation and the account menu; before
 * a book exists it passes only the wordmark and the account menu.
 */
export function AppHeader(props: {
  /** The wordmark as a link home, drawn by the application's router. It carries the `wordmark` class. */
  wordmark: JSX.Element;
  /** The name of the book. Long names are cut with an ellipsis and keep their full text in a tooltip. */
  name?: string | undefined;
  /** An interactive workspace control beside the wordmark (takes the place of the plain name on hosted accounts). */
  book?: JSX.Element;
  /** The navigation (`AppNav`). */
  children?: JSX.Element;
  /** The person's own menu (`AccountMenu`), last, at the right edge. */
  account?: JSX.Element;
}): JSX.Element {
  return (
    <header class="app-header">
      <div class="app-brand">
        {props.wordmark}
        <Show
          when={props.book}
          fallback={
            <Show when={props.name}>
              {(name) => (
                <span class="app-book-name" title={name()}>
                  {name()}
                </span>
              )}
            </Show>
          }
        >
          {props.book}
        </Show>
      </div>
      {props.children}
      <Show when={props.account}>
        <div class="app-header-account">{props.account}</div>
      </Show>
    </header>
  );
}
