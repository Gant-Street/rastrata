import { expect, test } from "bun:test";
import { accessNote, readingNote, unreadableNote } from "../../src/access-note";

test("the account menu says what is true of the service the page talks to", () => {
  // The installed service is locked: the menu says so, and does not call itself a development build.
  expect(accessNote("key")).toBe("Runs only on this computer. Only the owner can open it.");
  expect(accessNote("key")).not.toContain("development");
  expect(accessNote("key")).not.toContain("not configured");
  // The development API is open, and the page never calls itself a development build.
  expect(accessNote("open")).toBe("");
  // Before the service has answered, or when it cannot (the preview server, a stopped service),
  // nothing is claimed either way: a hosted page must never say, even for a moment, that it runs on this computer.
  expect(accessNote(undefined)).toBe("");
});

test("the banner says it is reading the books, and about how long, in the words the command line uses", () => {
  expect(readingNote(null)).toBe("Reading your books");
  expect(readingNote(0)).toBe("Reading your books, almost done");
  expect(readingNote(4.9)).toBe("Reading your books, almost done");
  expect(readingNote(5)).toBe("Reading your books, about 5 seconds");
  expect(readingNote(41)).toBe("Reading your books, about 40 seconds");
  expect(readingNote(57)).toBe("Reading your books, about 55 seconds");
  expect(readingNote(58)).toBe("Reading your books, about a minute");
  expect(readingNote(89)).toBe("Reading your books, about a minute");
  expect(readingNote(240)).toBe("Reading your books, about 4 minutes");
  expect(readingNote(3 * 3600)).toBe("Reading your books, about 3 hours");
  // A service that could not read them says so, and where to look.
  expect(unreadableNote).toBe("Your books could not be read: run rastrata doctor in a terminal");
});

test("signed in to a hosted service, the account menu says who, and not that it runs on this computer", () => {
  expect(accessNote("key", true)).toBe("Signed in as the owner");
  // Not signed in to one: as before.
  expect(accessNote("key", false)).toBe(accessNote("key"));
});

test("on a service with accounts the note says who is signed in and as what, and nothing about an owner key", () => {
  const ann = { email: "ann@example.com", role: "owner" } as const;
  expect(accessNote("key", true, ann)).toBe("Signed in as ann@example.com, Owner");
  expect(accessNote(undefined, true, { email: "bob@example.com", role: "accountant" })).toBe(
    "Signed in as bob@example.com, Accountant",
  );
  // Before the workspace has said what the role is, the address is enough.
  expect(accessNote("key", true, { email: "ann@example.com" })).toBe(
    "Signed in as ann@example.com",
  );
  expect(accessNote("key", true, ann)).not.toContain("owner key");
});
