import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { viewFor } from "../lib/room";
import { DECKS } from "../lib/types";
import type { ClientMessage, RoomState } from "../lib/types";
import { useRoomConnection } from "../src/useRoomConnection";
import type { RoomConnection } from "../src/useRoomConnection";
import { AWAY_MS, comeBack, flakyNetwork, leaveTab, show } from "./flaky/browser";
import { numbers, wait } from "./flaky/clock";
import { newLine, OPEN } from "./flaky/line";
import type { FlakyNetwork, RoomServer } from "./flaky/network";
import { newRoomId, tapInNewRoom } from "./flaky/newRoomTaps";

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

function summary(room: RoomState | null): string {
  if (room === null) return "no room";
  const { participants, phase, deck, topic, round, lastRound } = room;
  return JSON.stringify([Object.values(participants), phase, deck, topic, round, lastRound]);
}

function enterRoom(net: FlakyNetwork, seed: number, roomId: string) {
  const below = numbers(seed);
  const team = [newLine("bob"), newLine("cat")];
  const page = renderHook(() => useRoomConnection(roomId, ALICE));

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
    net.tapped(value, current().room?.round);
    current().send({ type: "vote", value });
  }

  function unvote(): void {
    net.tapped(null);
    current().send({ type: "unvote" });
  }

  function tap(): void {
    const { room, selfId, reconnecting } = current();
    if (room === null || reconnecting) return;
    const value = pick(DECKS[room.deck], "?");
    if (room.participants[selfId]?.vote === value) unvote();
    else vote(value);
  }

  function otherTap(): void {
    const { room, selfId, reconnecting, send } = current();
    const self = room?.participants[selfId];
    if (room === null || self === undefined || reconnecting) return;
    const newDeck = room.deck === "tshirt" ? "fibonacci" : "tshirt";
    const nextStep: ClientMessage =
      room.phase === "revealed"
        ? { type: "newRound" }
        : { type: room.lastRound === null ? "reveal" : "restoreRound" };
    const messages: ClientMessage[] = [
      nextStep,
      nextStep,
      { type: "changeDeck", deck: newDeck },
      { type: "setObserver", isObserver: !self.isObserver },
      { type: "rename", name: `Alice ${below(3)}` },
      { type: "setTopic", topic: `Ticket ${below(3)}` },
    ];
    send(pick(messages, nextStep));
  }

  function teammate(): void {
    const messages = [
      { type: "vote", value: "?" },
      { type: "vote", value: "?" },
      { type: "unvote" },
      { type: "reveal" },
      { type: "newRound" },
      { type: "restoreRound" },
      { type: "setTopic", topic: "The team's" },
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

  async function play(count: number): Promise<void> {
    const steps = [tap, tap, otherTap, otherTap, teammate, teammate, trouble, leaveTab];
    const step = pick(steps, tap);
    act(step);
    await wait(step === leaveTab ? AWAY_MS : pick([10, 40, 200, 900, 3000], 10));
    if (step === leaveTab) act(comeBack);
    if (count > 1) await play(count - 1);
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
      current().send({ type: "setObserver", isObserver: false });
      vote("8");
    });
    await wait(100);
  }

  return { gather, play, calmDown, current, leave: page.unmount };
}

async function playToTheEnd(net: FlakyNetwork, alice: ReturnType<typeof enterRoom>) {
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
}

function createRoomAlone(net: FlakyNetwork, seed: number) {
  net.delay = [5, 100, 600, 2500][seed % 4] ?? 5;
  return enterRoom(net, seed, newRoomId(net, `created-${seed}`));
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
      const net = flakyNetwork(startRoom);
      const alice = enterRoom(net, seed, "room");
      alice.gather();
      await playToTheEnd(net, alice);
    },
  );

  it.each(SEEDS)("ends the same way for someone who just created the room (%i)", async (seed) => {
    expect.hasAssertions();
    const net = flakyNetwork(startRoom);
    const alice = createRoomAlone(net, seed);
    expect(alice.current().room).not.toBeNull();
    await alice.play(3);
    act(alice.gather);
    await playToTheEnd(net, alice);
  });

  it.each(SEEDS)("counts each tap once, before and after a new room answers (%i)", async (seed) => {
    expect.hasAssertions();
    const net = flakyNetwork(startRoom);
    const alice = tapInNewRoom(net, seed);
    await alice.tapAway(12);
    await wait(5000);

    const { room, selfId } = alice.current();
    const { state } = net.room;
    expect(state.participants[selfId]).toStrictEqual(alice.expected().participants[selfId]);
    expect(state.topic).toBe(alice.expected().topic);
    expect(summary(room)).toBe(summary(viewFor(state, selfId)));
    expect(alice.screensOutOfTurn()).toStrictEqual([]);
    alice.leave();
  });
});
