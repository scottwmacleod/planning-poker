import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_CONNECTIONS_PER_ROOM } from "../lib/types";
import { useRoomConnection } from "../src/useRoomConnection";
import type { Identity, RoomConnection } from "../src/useRoomConnection";
import { flakyNetwork, show } from "./flaky/browser";
import { wait } from "./flaky/clock";
import { newLine } from "./flaky/line";
import type { FlakyNetwork, RoomServer } from "./flaky/network";

vi.mock(import("partyserver"), () => ({
  Server: class {
    public ctx = { setWebSocketAutoResponse: vi.fn<() => void>(), waitUntil: vi.fn<() => void>() };
  },
}));

const SERVER = "../room-server/server";
const ALICE = { name: "Alice", isObserver: false };

function open(identity: Identity | null = ALICE) {
  const shown: RoomConnection[] = [];
  const page = renderHook(
    (props: { identity: Identity | null }) => {
      const connection = useRoomConnection("room", props.identity);
      shown.push(connection);
      return connection;
    },
    { initialProps: { identity } },
  );
  return {
    page,
    current: () => page.result.current,
    saidUnreachable: () => shown.some(({ unreachable }) => unreachable),
  };
}

function isInRoom({ room, selfId, unreachable }: RoomConnection): boolean {
  return room !== null && Object.hasOwn(room.participants, selfId) && !unreachable;
}

function setOnline(online: boolean): void {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  globalThis.dispatchEvent(new Event(online ? "online" : "offline"));
}

describe("a network that refuses the room's connections", () => {
  let net: FlakyNetwork;

  beforeEach(async () => {
    const { PokerRoom } = await vi.importActual<{ PokerRoom: new () => RoomServer }>(SERVER);
    vi.useFakeTimers();
    vi.stubGlobal("WebSocketRequestResponsePair", Array);
    show("visible");
    net = flakyNetwork(() => new PokerRoom());
    net.isRefusing = true;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is named within 2 seconds, and the room opens by itself once it's let through", async () => {
    expect.assertions(3);
    const { page, current } = open();
    await wait(1000);
    expect(current().unreachable).toBe(false);
    await wait(1000);
    expect(current().unreachable).toBe(true);
    await wait(20_000);
    net.isRefusing = false;
    await wait(2500);
    expect(isInRoom(current())).toBe(true);
    page.unmount();
  });

  it("gets a fresh chance on try again, and is named again if nothing has changed", async () => {
    expect.assertions(3);
    const { page, current } = open();
    await wait(2000);
    act(() => {
      current().retry();
    });
    await wait(1000);
    expect(current().unreachable).toBe(false);
    await wait(1000);
    expect(current().unreachable).toBe(true);
    net.isRefusing = false;
    act(() => {
      current().retry();
    });
    await wait(200);
    expect(isInRoom(current())).toBe(true);
    page.unmount();
  });

  it("isn't mentioned while you type your name, but is soon after", async () => {
    expect.assertions(2);
    const { page, current } = open(null);
    await wait(10_000);
    expect(current().unreachable).toBe(false);
    page.rerender({ identity: ALICE });
    await wait(2100);
    expect(current().unreachable).toBe(true);
    page.unmount();
  });

  it("is named when it starts refusing after a first connection that dropped", async () => {
    expect.assertions(1);
    net.isRefusing = false;
    const { page, current } = open(null);
    await wait(1000);
    net.isRefusing = true;
    net.dropAll();
    page.rerender({ identity: ALICE });
    await wait(2500);
    expect(current().unreachable).toBe(true);
    page.unmount();
  });

  it("isn't blamed when a connection got through in between", async () => {
    expect.assertions(3);
    const { page, current, saidUnreachable } = open(null);
    await wait(900);
    net.isRefusing = false;
    await wait(1100);
    expect(net.room.getConnections()).toHaveLength(1);
    net.isRefusing = true;
    net.dropAll();
    page.rerender({ identity: ALICE });
    await wait(400);
    net.isRefusing = false;
    await wait(5000);
    expect(isInRoom(current())).toBe(true);
    expect(saidUnreachable()).toBe(false);
    page.unmount();
  });

  it.each<[string, () => void]>([
    [
      "a server that refuses for a second",
      () => {
        setTimeout(() => {
          net.isRefusing = false;
        }, 1000);
      },
    ],
    [
      "a slow network",
      () => {
        net.isRefusing = false;
        net.delay = 1500;
      },
    ],
    [
      "going offline and back",
      () => {
        setOnline(false);
        setTimeout(() => {
          net.isRefusing = false;
          act(() => {
            setOnline(true);
          });
        }, 7000);
      },
    ],
    [
      "waking from sleep",
      () => {
        show("hidden");
        setTimeout(() => {
          act(() => {
            show("visible");
          });
        }, 6000);
        setTimeout(() => {
          net.isRefusing = false;
        }, 6500);
      },
    ],
  ])("isn't blamed for %s", async (_, happen) => {
    expect.assertions(2);
    act(happen);
    const { page, current, saidUnreachable } = open();
    await wait(20_000);
    expect(isInRoom(current())).toBe(true);
    expect(saidUnreachable()).toBe(false);
    page.unmount();
  });

  it("isn't blamed for a full room", async () => {
    expect.assertions(2);
    net.isRefusing = false;
    for (let i = 0; i < MAX_CONNECTIONS_PER_ROOM; i += 1) net.connect(newLine(`p${i}`));
    const { page, current, saidUnreachable } = open();
    await wait(20_000);
    expect(current().full).toBe(true);
    expect(saidUnreachable()).toBe(false);
    page.unmount();
  });

  it("only says it's reconnecting to someone already in the room", async () => {
    expect.assertions(4);
    net.isRefusing = false;
    const { page, current, saidUnreachable } = open();
    await wait(1000);
    net.isRefusing = true;
    net.dropAll();
    await wait(20_000);
    expect(current().reconnecting).toBe(true);
    net.isRefusing = false;
    await wait(2500);
    expect(isInRoom(current())).toBe(true);
    expect(current().reconnecting).toBe(false);
    expect(saidUnreachable()).toBe(false);
    page.unmount();
  });
});
