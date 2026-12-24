import { afterEach, expect, test } from "bun:test";
import { scrollEdges } from "../src/scroll-edges";

const originalResizeObserver = globalThis.ResizeObserver;
const originalMutationObserver = globalThis.MutationObserver;
const originalRaf = globalThis.requestAnimationFrame;
const originalCancelRaf = globalThis.cancelAnimationFrame;

afterEach(() => {
  globalThis.ResizeObserver = originalResizeObserver;
  globalThis.MutationObserver = originalMutationObserver;
  globalThis.requestAnimationFrame = originalRaf;
  globalThis.cancelAnimationFrame = originalCancelRaf;
});

test("scrollEdges watches the scroll container and flow children while skipping positioned tab indicators", async () => {
  const observed: unknown[] = [];
  class FakeResizeObserver {
    observe(target: Element) {
      observed.push(target);
    }
    disconnect() {
      observed.length = 0;
    }
    unobserve() {}
  }
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
  globalThis.MutationObserver = undefined as unknown as typeof MutationObserver;
  globalThis.requestAnimationFrame = (() => 1) as unknown as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = (() => {}) as unknown as typeof cancelAnimationFrame;

  const trigger = { getAttribute: (name: string) => (name === "data-part" ? "trigger" : null) };
  const indicator = {
    getAttribute: (name: string) => (name === "data-part" ? "indicator" : null),
  };
  const element = {
    children: [trigger, indicator],
    setAttribute: () => {},
    hasAttribute: () => false,
    toggleAttribute: () => false,
    addEventListener: () => {},
    removeEventListener: () => {},
  } as unknown as HTMLElement;

  scrollEdges(element);
  await Promise.resolve();

  expect(observed).toEqual([element, trigger]);
});
