import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BrowserSocket } from "../test/flaky/browserSocket";
import { wait } from "../test/flaky/clock";
import { OPEN } from "../test/flaky/line";
import { FlakyNetwork } from "../test/flaky/network";
import type { RoomServer } from "../test/flaky/network";
import App from "./App";

const { capture } = vi.hoisted(() => ({ capture: vi.fn<(...event: unknown[]) => void>() }));
vi.mock(import("../vendor/base/tooling/analytics/sm-posthog.js"), () => ({
  capture,
  startPostHog: vi.fn<() => void>(),
}));
vi.mock(import("partyserver"), () => ({
  Server: class {
    public ctx = { setWebSocketAutoResponse: vi.fn<() => void>(), waitUntil: vi.fn<() => void>() };
  },
}));

const SERVER = "../room-server/server";

function tap(name: string): void {
  fireEvent.click(screen.getByRole("button", { name }));
}

function events(name: string): unknown[][] {
  return capture.mock.calls.filter(([event]) => event === name);
}

describe("creating a room", () => {
  let net: FlakyNetwork;

  beforeEach(async () => {
    const { PokerRoom } = await vi.importActual<{ PokerRoom: new () => RoomServer }>(SERVER);
    vi.useFakeTimers();
    vi.stubGlobal("WebSocketRequestResponsePair", Array);
    net = new FlakyNetwork(() => new PokerRoom());
    net.delay = 200;
    const dial = vi.fn<(url: string) => BrowserSocket>((url) => new BrowserSocket(url, net));
    vi.stubGlobal("WebSocket", Object.assign(dial, { OPEN }));
    localStorage.setItem("poker-name", "Alice");
    capture.mockClear();
    render(<App />);
    tap("Create room");
    await vi.dynamicImportSettled();
    await wait(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    globalThis.history.replaceState(null, "", "/");
  });

  it("shows the room at once, but times the join by the server's answer", async () => {
    expect.hasAssertions();
    expect(screen.getByRole("heading", { name: "Invite your team" })).toBeInTheDocument();
    tap("Start voting on my own");
    tap("5");
    await wait(300);
    expect(capture.mock.calls).toStrictEqual([["room_created"]]);

    await wait(500);
    expect(events("room_joined")).toStrictEqual([
      ["room_joined", { is_creator: true, socket_ms: 600 }],
    ]);
    await wait(500);
    expect(events("vote_cast")).toHaveLength(1);
    expect(events("votes_revealed")).toStrictEqual([["votes_revealed", { voters: 1, auto: true }]]);
    expect(Object.values(net.room.state.participants)).toMatchObject([
      { name: "Alice", vote: "5" },
    ]);
  });

  it("waits for the server when you come back to the room later", async () => {
    expect.hasAssertions();
    await wait(1000);
    const room = globalThis.location.pathname;
    act(() => {
      globalThis.history.pushState(null, "", "/");
      globalThis.dispatchEvent(new PopStateEvent("popstate"));
    });
    act(() => {
      globalThis.history.pushState(null, "", room);
      globalThis.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.getByRole("status")).toHaveTextContent("Connecting…");
    await wait(1000);
    expect(screen.getByRole("heading", { name: "Invite your team" })).toBeInTheDocument();
  });
});
