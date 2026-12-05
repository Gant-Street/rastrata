/** A screen that is fetched when it is first wanted, not sent with the page: every screen but Home is its own file of the build, so that the script the first draw waits for holds the shell, Home
 * and what they share, and a person who opens Reports does not first wait for the code of Rules, Tax and the import of a year of books (docs/reference/program/performance.md, "The critical
 * script").
 *
 * Preloading runs through a retryable promise wrapper before touching `lazyRouteComponent`'s own
 * preload state, so a transient offline/CDN hiccup during idle background preload never poisons
 * an unvisited route for the rest of the session. */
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
  const inner = lazyRouteComponent(retryableLoad as never, name as never) as unknown as Screen<
    PropsOf<M[K]>
  >;
  const wrapped = ((props: PropsOf<M[K]>) => inner(props)) as Screen<PropsOf<M[K]>>;
  wrapped.preload = async () => {
    await retryableLoad();
    await inner.preload?.();
  };
  return wrapped;
}
