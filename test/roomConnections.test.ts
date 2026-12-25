import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { viewFor } from "../lib/room";
import { DECKS } from "../lib/types";
import type { RoomState } from "../lib/types";
import { useRoomConnection } from "../src/useRoomConnection";
import type { RoomConnection } from "../src/useRoomConnection";
import { BrowserSocket } from "./flaky/browserSocket";
import { newLine, OPEN } from "./flaky/line";
import { FlakyNetwork } from "./flaky/network";
import type { RoomServer } from "./flaky/network";

vi.mock(import("partyserver"), () => ({
  Server: class {
    public ctx = { setWebSocketAutoResponse: vi.fn<() => void>(), waitUntil: vi.fn<() => void>() };
  },
}));

const SERVER = "../room-server/server";
const ALICE = { name: "Alice", isObserver: false };
const SEEDS = Array.from({ length: 200 }, (_, index) => index + 1);

function setOnline(online: boolean): void {
  if (navigator.onLine === online) return;
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  globalThis.dispatchEvent(new Event(online ? "online" : "offline"));
}

function show(visibility: DocumentVisibilityState): void {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(visibility);
  document.dispatchEvent(new Event("visibilitychange"));
}

function numbers(seed: number): (below: number) => number {
  let value = seed;
  return (below) => {
    value = (value * 48_271) % 2_147_483_647;
    return value % below;
  };
}

async function finishPromises(ticks = 4): Promise<void> {
  await Promise.resolve();
  if (ticks > 1) await finishPromises(ticks - 1);
}

async function waitUntil(end: number): Promise<void> {
  if (Date.now() >= end) return;
  act(() => {
    vi.advanceTimersToNextTimer();
  });
  await finishPromises();
  await waitUntil(end);
}

async function wait(ms: number): Promise<void> {
  setTimeout(vi.fn<() => void>(), ms);
  await waitUntil(Date.now() + ms);
}

function summary(room: RoomState | null): string {
  const people = Object.values(room?.participants ?? {});
  return JSON.stringify([room?.phase, room?.deck, people.map(({ id, vote }) => [id, vote])]);
}

function enterRoom(net: FlakyNetwork, seed: number) {
  const below = numbers(seed);
  const team = [newLine("bob"), newLine("cat")];
  const page = renderHook(() => useRoomConnection("room", ALICE));

  function pick<T>(options: readonly T[], fallback: T): T {
    return options[below(options.length)] ?? fallback;
  }

  function current(): RoomConnection {
    return page.result.current;
  }

  function gather(): void {
    for (const line of team.filter((member) => !net.room.getConnections().includes(member))) {
      line.readyState = OPEN;
      net.connect(line);
      net.teammateSays(line, { type: "join", name: line.id, isObserver: false });
    }
  }

  function vote(value: string): void {
    net.tapped(value);
    current().send({ type: "vote", value });
  }

  function tap(): void {
    const { room, selfId, reconnecting, send } = current();
    if (room === null || reconnecting) return;
    const value = pick(DECKS[room.deck], "?");
    if (room.participants[selfId]?.vote === value) send({ type: "unvote" });
    else vote(value);
  }

  function teammate(): void {
    const messages = [
      { type: "vote", value: "?" },
      { type: "vote", value: "?" },
      { type: "unvote" },
      { type: "reveal" },
      { type: "newRound" },
      { type: "changeDeck", deck: pick(["fibonacci", "tshirt"], "tshirt") },
    ];
    net.teammateSays(pick(team, newLine("")), pick<object>(messages, {}));
  }

  function trouble(): void {
    const troubles = [
      () => {
        for (const socket of net.sockets) socket.lifespan = 0;
        net.lifespan = pick([0, Infinity], 0);
      },
      () => {
        net.lifespan = pick([1, 2, 3, 4, 5], 1);
        net.dropAll();
      },
      () => {
        net.delay = pick([5, 100, 600, 2500], 5);
      },
      () => {
        setOnline(!navigator.onLine);
      },
      () => {
        show(document.visibilityState === "visible" ? "hidden" : "visible");
      },
      () => {
        net.wakeRoom();
      },
      () => {
        net.restartRoom();
        gather();
      },
    ];
    pick(troubles, gather)();
  }

  async function play(steps: number): Promise<void> {
    act(pick([tap, tap, tap, teammate, teammate, trouble], tap));
    await wait(pick([10, 40, 200, 900, 3000], 10));
    if (steps > 1) await play(steps - 1);
  }

  async function calmDown(): Promise<void> {
    net.lifespan = Infinity;
    net.delay = 25;
    act(() => {
      setOnline(true);
      show("visible");
    });
    await wait(12_000);
    act(gather);
    net.teammateSays(pick(team, newLine("")), { type: "changeDeck", deck: "fibonacci" });
    await wait(100);
    net.wakeRoom();
    act(() => {
      vote("8");
    });
    await wait(100);
  }

  gather();
  return { play, calmDown, current, leave: page.unmount };
}

describe("a room on a bad network", () => {
  let startRoom: () => RoomServer;

  beforeAll(async () => {
    const { PokerRoom } = await vi.importActual<{ PokerRoom: new () => RoomServer }>(SERVER);
    startRoom = () => new PokerRoom();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocketRequestResponsePair", Array);
    show("visible");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(SEEDS)(
    "ends with everyone in the same room and every vote in its round (%i)",
    async (seed) => {
      expect.hasAssertions();
      const net = new FlakyNetwork(startRoom);
      const dial = vi.fn<(url: string) => BrowserSocket>((url) => new BrowserSocket(url, net));
      vi.stubGlobal("WebSocket", Object.assign(dial, { OPEN }));
      const alice = enterRoom(net, seed);
      await alice.play(25);
      await alice.calmDown();

      const { room, selfId, reconnecting } = alice.current();
      const { state } = net.room;
      expect(net.strayVotes).toStrictEqual([]);
      expect(net.sockets.filter(({ readyState }) => readyState < 2)).toHaveLength(1);
      expect(reconnecting).toBe(false);
      expect(Object.keys(state.participants)).toHaveLength(3);
      expect(state.participants[selfId]?.vote).toBe("8");
      expect(summary(room)).toBe(summary(viewFor(state, selfId)));
      alice.leave();
    },
  );
});
