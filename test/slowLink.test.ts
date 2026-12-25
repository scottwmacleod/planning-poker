import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useRoomConnection } from "../src/useRoomConnection";
import type { RoomConnection } from "../src/useRoomConnection";
import { comeBack, flakyNetwork } from "./flaky/browser";
import { wait } from "./flaky/clock";
import type { FlakyNetwork, RoomServer } from "./flaky/network";

vi.mock(import("partyserver"), () => ({
  Server: class {
    public ctx = { setWebSocketAutoResponse: vi.fn<() => void>(), waitUntil: vi.fn<() => void>() };
  },
}));

const SERVER = "../room-server/server";
const ALICE = { name: "Alice", isObserver: false };
const OPENS_IN_6_SECONDS = 3000;

function enter() {
  return renderHook(() => useRoomConnection("room", ALICE));
}

function close(net: FlakyNetwork): void {
  net.dropAll();
}

function goSilent(net: FlakyNetwork): void {
  for (const socket of net.sockets) socket.lifespan = 0;
}

function isInRoom({ room, selfId }: RoomConnection): boolean {
  return room !== null && Object.hasOwn(room.participants, selfId);
}

function isLive(connection: RoomConnection): boolean {
  return isInRoom(connection) && !connection.reconnecting && !connection.unreachable;
}

function connectionsTried(net: FlakyNetwork): number {
  return net.sockets.length;
}

describe("a link so slow that a connection takes 6 seconds to open", () => {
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

  it("lets you into the room, though the first two tries give up at 4 seconds", async () => {
    expect.assertions(3);
    net.delay = OPENS_IN_6_SECONDS;
    const page = enter();
    await wait(14_100);
    expect(isInRoom(page.result.current)).toBe(true);
    expect(connectionsTried(net)).toBe(3);
    await wait(6000);
    expect(isLive(page.result.current)).toBe(true);
    page.unmount();
  });

  it("lets you in on the first try if the page itself came slowly", async () => {
    expect.assertions(2);
    const page = { entryType: "navigation", requestStart: 0, responseStart: 2000 };
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      { ...page, name: "", startTime: 0, duration: 0, toJSON: () => page },
    ]);
    net.delay = OPENS_IN_6_SECONDS;
    const alice = enter();
    await wait(6100);
    expect(isInRoom(alice.result.current)).toBe(true);
    await wait(20_000);
    expect(connectionsTried(net)).toBe(1);
    alice.unmount();
  });

  it.each([close, goSilent])("has you back after a connection ends (%p)", async (end) => {
    expect.assertions(2);
    const page = enter();
    await wait(1000);
    net.delay = OPENS_IN_6_SECONDS;
    end(net);
    await wait(40_000);
    expect(isLive(page.result.current)).toBe(true);
    expect(net.sockets.filter(({ readyState }) => readyState < 2)).toHaveLength(1);
    page.unmount();
  });

  it("still says so after 8 seconds if nothing answers, and keeps trying", async () => {
    expect.assertions(5);
    net.lifespan = 0;
    const page = enter();
    await wait(3990);
    expect(connectionsTried(net)).toBe(1);
    await wait(4009);
    expect([connectionsTried(net), page.result.current.unreachable]).toStrictEqual([2, false]);
    await wait(20);
    expect([connectionsTried(net), page.result.current.unreachable]).toStrictEqual([3, true]);
    net.lifespan = Infinity;
    await wait(9900);
    expect(isInRoom(page.result.current)).toBe(false);
    await wait(200);
    expect(isLive(page.result.current)).toBe(true);
    page.unmount();
  });
});
