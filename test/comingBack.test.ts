import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HIDDEN_VOTE } from "../lib/types";
import { useRoomConnection } from "../src/useRoomConnection";
import { AWAY_MS, comeBack, flakyNetwork, leaveTab } from "./flaky/browser";
import { wait } from "./flaky/clock";
import type { FlakyNetwork, RoomServer } from "./flaky/network";
import { teammateIn, votesIn } from "./flaky/teammate";

vi.mock(import("partyserver"), () => ({
  Server: class {
    public ctx = { setWebSocketAutoResponse: vi.fn<() => void>(), waitUntil: vi.fn<() => void>() };
  },
}));

const SERVER = "../room-server/server";
const ALICE = { name: "Alice", isObserver: false };

async function voteThenLeaveTab(net: FlakyNetwork) {
  const bob = teammateIn(net);
  const page = renderHook(() => useRoomConnection("room", ALICE));
  await wait(1000);
  act(() => {
    page.result.current.send({ type: "vote", value: "5" });
  });
  await wait(1000);
  act(leaveTab);
  await wait(AWAY_MS);
  bob.seen.length = 0;
  return { page, seen: bob.seen };
}

async function comeAndGo(times: number): Promise<void> {
  act(comeBack);
  await wait(5000);
  act(leaveTab);
  await wait(AWAY_MS);
  if (times > 1) await comeAndGo(times - 1);
}

describe("coming back to a tab after more than 30 seconds", () => {
  let net: FlakyNetwork;

  beforeEach(async () => {
    const { PokerRoom } = await vi.importActual<{ PokerRoom: new () => RoomServer }>(SERVER);
    vi.useFakeTimers();
    vi.stubGlobal("WebSocketRequestResponsePair", Array);
    act(comeBack);
    net = flakyNetwork(() => new PokerRoom());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("changes nothing for a teammate while the connection still works", async () => {
    expect.hasAssertions();
    const { page, seen } = await voteThenLeaveTab(net);
    await comeAndGo(5);
    expect(seen).toStrictEqual([]);
    expect(net.sockets).toHaveLength(6);
    expect(net.sockets.filter(({ readyState }) => readyState < 2)).toHaveLength(1);
    expect(net.room.getConnections()).toHaveLength(2);
    expect(votesIn(page.result.current.room)).toStrictEqual([null, "5"]);
    page.unmount();
  });

  it("has you back at once, vote and all, if the connection died", async () => {
    expect.hasAssertions();
    const { page, seen } = await voteThenLeaveTab(net);
    for (const socket of net.sockets) socket.lifespan = 0;
    net.delay = 100;
    act(comeBack);
    await wait(310);
    expect(seen.map((room) => votesIn(room))).toStrictEqual([[null, HIDDEN_VOTE]]);
    await wait(100);
    expect(votesIn(page.result.current.room)).toStrictEqual([null, "5"]);
    page.unmount();
  });
});
