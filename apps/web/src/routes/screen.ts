/** A screen that is fetched when it is first wanted, not sent with the page: every screen but Home is its own file of the build, so that the script the first draw waits for holds the shell, Home
 * and what they share, and a person who opens Reports does not first wait for the code of Rules, Tax and the import of a year of books (docs/reference/program/performance.md, "The critical
 * script").
 *
 * `retryableLoad` ensures a transient offline/CDN hiccup never caches a rejected import promise,
 * while returning `lazyRouteComponent` directly preserves TanStack Router's one-shot reload when a
 * release replaces a chunk with 404. */
import { lazyRouteComponent } from "@tanstack/solid-router";
import type { JSX } from "solid-js";

/** A screen as the registry holds it: a component that may say how to have its file fetched ahead. */
export interface Screen<P = unknown> {
  (props: P): JSX.Element;
  /** Fetch the screen's file now (cached on success; retried cleanly if a prior preload failed). */
  preload?: () => Promise<void>;
}

type PropsOf<C> = C extends (props: infer P) => JSX.Element ? P : never;

/** The screen `name` of the module `load` imports. */
export function screen<M extends Record<string, unknown>, K extends keyof M & string>(
  load: () => Promise<M>,
  name: K,
): Screen<PropsOf<M[K]>> {
  let cached: Promise<M> | undefined;
  const retryableLoad = (): Promise<M> => {
    if (!cached) {
      const attempt = load().catch((error) => {
        if (cached === attempt) cached = undefined;
        throw error;
      });
      cached = attempt;
    }
    return cached;
  };
  return lazyRouteComponent(retryableLoad as never, name as never) as unknown as Screen<
    PropsOf<M[K]>
  >;
}
