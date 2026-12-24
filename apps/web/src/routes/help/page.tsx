import {
  Button,
  buttonAttrs,
  IndexList,
  type IndexLinkProps,
  Loading,
  Notice,
  PageHeader,
  Prose,
  ProseCode,
} from "@rastrata/ui";
import { useLocation, useParams } from "@tanstack/solid-router";
import { createEffect, createMemo, For, type JSX, on, Show } from "solid-js";
import { AppLink, useGoTo } from "../../app-link";
import { createKeyedLoader } from "../../loader";
import { helpAudience } from "./audience";
import { helpTopicHref } from "./pages";
import { type HelpDocument, helpContentPath, topicFor, topicsByGroup } from "./topics";

const words = {
  title: "Help",
  loading: "Loading this topic",
  missingTitle: "There is no such topic",
  missingBody: "It may have been renamed. Every topic is in the list.",
  all: "All topics",
  failedTitle: "This topic could not be opened",
  failedBody: "Nothing was changed. Try again in a moment.",
  retry: "Try again",
  contents: "On this page",
};

/** The headings a topic is cut into, read from its text: the list beside it on a wide screen. */
const headingsOf = (document: HelpDocument): { id: string; text: string }[] =>
  document.blocks.flatMap((block) => {
    if (block.kind !== "prose") return [];
    const parsed = new DOMParser().parseFromString(block.html, "text/html");
    return [...parsed.querySelectorAll("h2[id]")].map((heading) => ({
      id: heading.id,
      text: heading.textContent?.trim() ?? "",
    }));
  });

const link = (props: IndexLinkProps): JSX.Element => <AppLink {...props} />;

/** Help: every topic, under the place it belongs to. Hosted workspaces hand off to the public
 * searchable docs at rastrata.com/help/; self-hosted copies render offline in-app Help. */
export function HelpPage() {
  const audience = helpAudience();
  if (audience === "hosted") {
    window.location.replace(helpTopicHref(null, "hosted"));
    return null;
  }
  const groups = topicsByGroup(audience);
  return (
    <section class="app-help" aria-labelledby="help-title">
      <PageHeader titleId="help-title" title={words.title} />
      <div class="rt-sheet app-help-list rt-index-groups">
        <For each={groups}>
          {(group) => (
            <section aria-labelledby={`help-${group.id}`}>
              <h2 id={`help-${group.id}`} class="rt-index-groups-title">
                {group.label}
              </h2>
              <IndexList
                label={group.label}
                link={link}
                entries={group.topics.map((topic) => ({
                  label: topic.title,
                  href: `/help/${topic.id}`,
                }))}
              />
            </section>
          )}
        </For>
      </div>
    </section>
  );
}

/** A topic as the build wrote it for these readers. */
async function readTopic(path: string): Promise<HelpDocument> {
  const response = await fetch(path, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`Help answered ${response.status}`);
  return (await response.json()) as HelpDocument;
}

/** The way back to the list, beside the title: Help has no place in the bar at the top. */
const allTopics = (): JSX.Element => (
  <AppLink {...buttonAttrs({ variant: "secondary", size: "sm" })} href="/help">
    {words.all}
  </AppLink>
);

/** One topic of Help: its name, the way back to the list, and the how-to itself, read when it is opened.
 * The name is known before the text arrives, so the page is never another page first; a topic that does
 * not exist says so and offers the list. */
export function HelpTopicPage() {
  const params = useParams({ strict: false }) as () => { topic?: string };
  const location = useLocation();
  const audience = helpAudience();
  if (audience === "hosted") {
    const id = params().topic ?? null;
    const hash = location().hash ? `#${location().hash}` : "";
    window.location.replace(helpTopicHref(id ? `${id}${hash}` : null, "hosted"));
    return null;
  }
  const go = useGoTo();
  const topic = createMemo(() => topicFor(params().topic ?? "", audience));
  const content = createKeyedLoader(
    () => {
      const found = topic();
      return found ? helpContentPath(found.id, helpAudience()) : undefined;
    },
    (path) => readTopic(path),
  );
  // A link to one heading of a topic ("…#all-transactions") lands on it once the text is on the page.
  createEffect(
    on(
      () => [content.value(), location().hash] as const,
      ([document, hash]) => {
        if (!document || !hash) return;
        queueMicrotask(() =>
          window.document.getElementById(decodeURIComponent(hash))?.scrollIntoView(),
        );
      },
    ),
  );
  return (
    <section class="app-help app-help-page" aria-labelledby="help-title">
      <Show
        when={topic()}
        fallback={
          <>
            <PageHeader titleId="help-title" title={words.missingTitle} actions={allTopics()} />
            <Notice title={words.missingBody} role="status" />
          </>
        }
      >
        {(found) => (
          <>
            <PageHeader titleId="help-title" title={found().title} actions={allTopics()} />
            <Loading
              ready={content.value() !== undefined || content.error() !== undefined}
              shape="page"
              label={words.loading}
            >
              <Show
                when={content.value()}
                fallback={
                  <Notice title={words.failedTitle} tone="problem" role="alert">
                    <p>{words.failedBody}</p>
                    <Button
                      variant="secondary"
                      label={words.retry}
                      onClick={() => void content.reload()}
                    />
                  </Notice>
                }
              >
                {(document) => (
                  <div class="app-help-topic">
                    <article class="rt-sheet rt-prose-page app-help-sheet">
                      <For each={document().blocks}>
                        {(block) =>
                          block.kind === "code" ? (
                            <ProseCode text={block.text} />
                          ) : (
                            <Prose html={block.html} onNavigate={go} />
                          )
                        }
                      </For>
                    </article>
                    <Show when={headingsOf(document()).length > 1}>
                      <nav class="app-help-contents" aria-label={words.contents}>
                        <p class="app-help-contents-title">{words.contents}</p>
                        <ul>
                          <For each={headingsOf(document())}>
                            {(heading) => (
                              <li>
                                <a href={`#${heading.id}`}>{heading.text}</a>
                              </li>
                            )}
                          </For>
                        </ul>
                      </nav>
                    </Show>
                  </div>
                )}
              </Show>
            </Loading>
          </>
        )}
      </Show>
    </section>
  );
}
