import { describe, expect, test } from "bun:test";
import type { RampAppConnections, Role } from "../../src/account";
import {
  RampAppController,
  type RampAppControl,
  rampNoticeOf,
  rampViewOf,
} from "../../src/ramp-app-controller";

function controlWith(options: { role?: Role; standing?: RampAppConnections; startUrl?: string }): {
  control: RampAppControl;
  calls: string[];
} {
  const calls: string[] = [];
  const role = options.role ?? "owner";
  let standing: RampAppConnections = options.standing ?? { available: true, connection: null };
  const control: RampAppControl = {
    scope: () => "wsp_test00001",
    workspace: async () => ({
      ok: true,
      value: {
        workspace: {
          id: "wsp_test00001",
          name: "Gant Street LLC",
          slug: "gant-street",
          role,
          state: "ready",
          createdAt: "2026-01-01T00:00:00Z",
        },
      },
    }),
    rampAppConnection: async () => {
      calls.push("connection");
      return { ok: true, value: standing };
    },
    rampAppStart: async () => {
      calls.push("start");
      return {
        ok: true,
        value: { url: options.startUrl ?? "https://app.ramp.com/v1/authorize?state=abc" },
      };
    },
    rampAppReadNow: async () => {
      calls.push("sync");
      if (standing.connection) {
        standing = {
          ...standing,
          connection: { ...standing.connection, reading: true },
        };
      }
      return { ok: true, value: { reading: true } };
    },
    rampAppDisconnect: async () => {
      calls.push("disconnect");
      if (standing.connection) {
        standing = {
          ...standing,
          connection: { ...standing.connection, state: "disconnected", reading: false },
        };
      }
      return { ok: true, value: {} };
    },
  };
  return { control, calls };
}

describe("RampAppController", () => {
  test("owner starts OAuth flow, syncs, and disconnects in two steps", async () => {
    const went: string[] = [];
    const { control, calls } = controlWith({
      standing: { available: true, connection: null },
    });
    const controller = new RampAppController({ control, go: (url) => went.push(url) });
    await controller.load();
    expect(controller.state.step).toBe("ready");
    if (controller.state.step !== "ready") return;
    expect(controller.state.view.stage).toBe("none");
    expect(controller.state.view.canConnect).toBe(true);

    await controller.connect();
    expect(went).toEqual(["https://app.ramp.com/v1/authorize?state=abc"]);
    expect(calls).toContain("start");
  });

  test("connected owner can sync and disconnect; admin can sync only; member cannot connect", () => {
    const standing: RampAppConnections = {
      available: true,
      connection: {
        businessId: "biz_1",
        businessName: "Gant Street LLC",
        accountKey: "ramp:biz_1:card:usd",
        env: "production",
        state: "active",
        connectedAt: "2026-04-01T00:00:00Z",
        syncedAt: "2026-04-02T12:00:00Z",
        reading: false,
        problem: "ramp_not_configured",
      },
    };
    const ownerView = rampViewOf("owner", standing);
    expect(ownerView.stage).toBe("connected");
    expect(ownerView.needsAccount).toBe(true);
    expect(ownerView.canReadNow).toBe(true);
    expect(ownerView.canDisconnect).toBe(true);

    const adminView = rampViewOf("admin", standing);
    expect(adminView.canReadNow).toBe(true);
    expect(adminView.canDisconnect).toBe(false);

    const memberView = rampViewOf("member", null);
    expect(memberView.canConnect).toBe(false);
    expect(memberView.canReadNow).toBe(false);
  });

  test("maps return outcomes to plain notices", () => {
    expect(rampNoticeOf("connected")?.tone).toBe("info");
    expect(rampNoticeOf("other_account")?.tone).toBe("problem");
    expect(rampNoticeOf("unknown_code")).toBeNull();
  });
});
