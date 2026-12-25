import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_CONNECTIONS_PER_ROOM } from "../lib/types";
import { useRoomConnection } from "../src/useRoomConnection";
import type { RoomConnection } from "../src/useRoomConnection";
import { comeBack, flakyNetwork } from "./flaky/browser";
import { wait } from "./flaky/clock";
import { newLine } from "./flaky/line";
import type { FlakyNetwork, RoomServer } from "./flaky/network";
import { teammateIn, votesIn } from "./flaky/teammate";
import type { Teammate } from "./flaky/teammate";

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
const ALICE = { name: "Alice", isObserver: false };
const ONE_WAY_MS = 500;

function arrive() {
  const shown: RoomConnection[] = [];
  const page = renderHook(() => {
    const connection = useRoomConnection("room", ALICE);
    shown.push(connection);
    return connection;
  });
  return { page, shown, current: () => page.result.current };
}

function namesIn({ room }: RoomConnection): string[] {
  return Object.values(room?.participants ?? {}).map(({ name }) => name);
}

describe("arriving in a room", () => {
  let net: FlakyNetwork;
  let bob: Teammate;

  function tapFive(alice: ReturnType<typeof arrive>): void {
    net.tapped("5");
    act(() => {
      alice.current().send({ type: "vote", value: "5" });
    });
  }

  function bobSays(...messages: object[]): void {
    for (const message of messages) net.teammateSays(bob.line, message);
  }

  beforeEach(async () => {
    const { PokerRoom } = await vi.importActual<{ PokerRoom: new () => RoomServer }>(SERVER);
    vi.useFakeTimers();
    vi.stubGlobal("WebSocketRequestResponsePair", Array);
    act(comeBack);
    net = flakyNetwork(() => new PokerRoom());
    net.delay = ONE_WAY_MS;
    bob = teammateIn(net);
    capture.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the room with you in it as soon as the connection opens", async () => {
    expect.assertions(4);
    const alice = arrive();
    await wait(2 * ONE_WAY_MS + 10);
    expect(namesIn(alice.current())).toStrictEqual(["Bob", "Alice"]);
    expect(Object.keys(net.room.state.participants)).toHaveLength(1);
    const before = structuredClone(alice.current().room);
    await wait(2 * ONE_WAY_MS);
    expect(Object.keys(net.room.state.participants)).toHaveLength(2);
    expect(alice.current().room).toMatchObject({ ...before });
    alice.page.unmount();
  });

  it("times the join by the server's answer, and reports it once", async () => {
    expect.assertions(3);
    const alice = arrive();
    await wait(4 * ONE_WAY_MS - 10);
    expect(namesIn(alice.current())).toContain("Alice");
    expect(capture).not.toHaveBeenCalled();
    await wait(20);
    bobSays({ type: "vote", value: "3" });
    await wait(5000);
    expect(capture.mock.calls).toMatchObject([["room_joined", { socket_ms: 4 * ONE_WAY_MS }]]);
    alice.page.unmount();
  });

  it("counts a card tapped before the server has heard you join once, without a flicker", async () => {
    expect.assertions(4);
    const alice = arrive();
    await wait(2 * ONE_WAY_MS + 10);
    alice.shown.length = 0;
    tapFive(alice);
    bobSays({ type: "setTopic", topic: "Login page" });
    await wait(5000);
    const steps = alice.shown.map(({ room }) => votesIn(room).join(" "));
    expect(steps.slice(steps.indexOf(" 5")).filter((step) => step !== " 5")).toStrictEqual([]);
    expect(votesIn(net.room.state)).toStrictEqual([null, "5"]);
    expect(net.strayVotes).toStrictEqual([]);
    expect(capture.mock.calls.filter(([event]) => event === "vote_cast")).toHaveLength(1);
    alice.page.unmount();
  });

  it("drops a card tapped on arrival when the team has moved on to the next round", async () => {
    expect.assertions(3);
    const alice = arrive();
    await wait(2 * ONE_WAY_MS + 10);
    tapFive(alice);
    bobSays({ type: "vote", value: "3" }, { type: "reveal" }, { type: "newRound" });
    await wait(5000);
    expect(net.strayVotes).toStrictEqual([]);
    expect(votesIn(net.room.state)).toStrictEqual([null, null]);
    expect(votesIn(alice.current().room)).toStrictEqual([null, null]);
    alice.page.unmount();
  });

  it("counts a card tapped on arrival once you reconnect if the connection dies before the server hears you", async () => {
    expect.assertions(3);
    const alice = arrive();
    await wait(2 * ONE_WAY_MS + 10);
    net.sockets[0]!.lifespan = 0;
    tapFive(alice);
    await wait(10_000);
    expect(net.sockets.filter(({ readyState }) => readyState < 2)).toHaveLength(1);
    expect(votesIn(net.room.state)).toStrictEqual([null, "5"]);
    expect(votesIn(alice.current().room)).toStrictEqual([null, "5"]);
    alice.page.unmount();
  });

  it("never shows a full room to the person it turns away", async () => {
    expect.assertions(2);
    for (let i = 1; i < MAX_CONNECTIONS_PER_ROOM; i++) net.connect(newLine(`p${i}`));
    const alice = arrive();
    await wait(5000);
    expect(alice.shown.filter(({ room }) => room !== null)).toStrictEqual([]);
    expect(alice.current().full).toBe(true);
    alice.page.unmount();
  });
});
