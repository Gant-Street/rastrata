import { describe, expect, test } from "bun:test";
import { connectedLine, expiresSoon, expiresText } from "../src/agent/text";
import type { AgentConnectedRow } from "../src/agent/types";

const now = new Date("2026-12-22T12:00:00Z");
const row = (over: Partial<AgentConnectedRow>): AgentConnectedRow => ({
  id: "0000000000000001",
  name: "Claude",
  permissions: ["read", "draft"],
  status: "active",
  expiresAt: "2027-12-22T11:00:00.000Z",
  lastUsedAt: "2026-12-22T11:00:00.000Z",
  ...over,
});

describe("what ends a connected agent", () => {
  test("a connector says what would end it, since its day moves ahead each time it is used", () => {
    expect(expiresText(row({ renews: true }), now)).toBe("After a year unused");
    expect(connectedLine(row({ renews: true }), now)).toEndWith("expires after a year unused");
  });

  test("a command-line key says its day", () => {
    expect(expiresText(row({ expiresAt: "2027-03-22T12:00:00.000Z" }), now)).toBe("Mar 22, 2027");
  });

  test("a connector nobody has used for almost a year, or that ended, says the day", () => {
    const soon = row({ renews: true, expiresAt: "2026-12-24T12:00:00.000Z" });
    expect(expiresSoon(soon, now)).toBe(true);
    expect(expiresText(soon, now)).toBe("Dec 24, 2026");
    const ended = row({ renews: true, status: "expired", expiresAt: "2026-12-20T12:00:00.000Z" });
    expect(expiresText(ended, now)).toBe("Dec 20, 2026");
  });
});
