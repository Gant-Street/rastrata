import { describe, expect, test } from "bun:test";
import { checkLine, words } from "../src/safety/words";

// The Backups screen does not know which kind of book a check is replaying, so what it says about how
// long a check takes has to be true of both: a book made with the chain-head state commitment (every book
// made since 2026-10-07) replays in about a second for every thousand entries, and a book made before it in
// a time that grows with the square of the book. The service's own estimate, which does know, says what is
// left. These pin the copy so that neither kind is promised the other's time.
describe("what the Backups screen says about the time a check takes", () => {
  test("the note on a running check names the usual time and the slower kind of book", () => {
    expect(words.jobReplayNote).toContain("a second for every thousand entries");
    expect(words.jobReplayNote).toContain("earlier version");
  });

  test("it promises no time that is only true of one kind of book, and no shape that is only true of one", () => {
    for (const text of [words.jobReplayNote, words.verifyHint, words.restoreAfter]) {
      expect(text).not.toMatch(/22 seconds|minutes at several thousand|at the end|square/i);
    }
  });

  test("the estimate of what is left is called an estimate", () => {
    expect(words.jobRemaining("12 s")).toBe("about 12 s left (an estimate)");
  });
});

// A check's own message names the machinery (a SHA-256, a manifest, a chain hash, outcome and revision
// numbers, the backup's file name). None of it is shown, folded or not (rulings, 2026-11-28): each check
// is one plain line, and an unknown check is said plainly too.
describe("what a check of a backup says", () => {
  test("each check is one plain line, never the service's message", () => {
    const line = checkLine({
      code: "file_sha256",
      status: "passed",
      message: "The file is 16.5 MB and its SHA-256 matches the manifest.",
    });
    expect(line).toBe("The file is whole. Nothing has changed it since it was made.");
    expect(
      checkLine({
        code: "ledger_replay",
        status: "passed",
        message: "Replayed 1204 commands (1203 journals) in 41.2 s.",
      }),
    ).toBe("Every entry is there, in order.");
  });

  test("a failure says what it means", () => {
    expect(
      checkLine({
        code: "file_sha256",
        status: "failed",
        message: "The file does not match its manifest (same size, different SHA-256).",
      }),
    ).toBe("The file changed after it was made. This backup is damaged.");
    expect(
      checkLine({
        code: "restore_copy",
        status: "failed",
        message:
          "There is not enough free space for a working copy: 17 MB needed, 2 MB free in /x.",
      }),
    ).toBe("There is not enough free disk space to test it. Free some space and try again.");
  });

  test("a check with no words of its own is said plainly, never by its code or message", () => {
    const line = checkLine({ code: "brand_new", status: "failed", message: "chain hash a1b2…" });
    expect(line).toBe("This check failed.");
  });

  test("no line names the machinery", () => {
    for (const code of [
      "file_present",
      "file_sha256",
      "integrity",
      "ledger_stored",
      "working_copy",
      "restore_copy",
      "ledger_replay",
      "ledger_head",
      "kernel_chain",
      "trial_balance",
    ])
      for (const status of ["passed", "failed", "skipped"] as const)
        expect(checkLine({ code, status, message: "" })).not.toMatch(
          /SHA|manifest|hash|revision|outcome|SQLite|ledger|replay|journal/i,
        );
  });
});
