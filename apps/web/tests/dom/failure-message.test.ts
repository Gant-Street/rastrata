import { expect, test } from "bun:test";

// The preload gives every node a one-line way to print itself (support/dom-preload.ts says why): a check that fails
// with an element in hand says which element at once, and does not print the document behind it.
test("a check that fails with an element in hand names the element in one short line", () => {
  const list = document.createElement("ul");
  for (let line = 0; line < 200; line++) {
    const item = document.createElement("li");
    item.textContent = `Line ${line}`;
    list.append(item);
  }
  document.body.append(list);
  let message = "";
  try {
    expect(list).toBeNull();
  } catch (error) {
    message = (error as Error).message;
  }
  list.remove();
  expect(message).toContain("<ul><li>Line 0</li>");
  expect(message.length).toBeLessThan(600);
});

test("a text node prints as its name and its words", () => {
  const text = document.createTextNode("Balanced");
  let message = "";
  try {
    expect(text).toBeNull();
  } catch (error) {
    message = (error as Error).message;
  }
  expect(message).toContain('#text "Balanced"');
});
