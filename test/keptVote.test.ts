import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRoom } from "../lib/room";
import type { ClientMessage, RoomState } from "../lib/types";
import { voteToSendAgain } from "../src/keptVote";
import { useRoomConnection } from "../src/useRoomConnection";
import { flakyNetwork } from "./flaky/browser";
import { wait } from "./flaky/clock";
import type { FlakyNetwork, RoomServer } from "./flaky/network";
import { teammateIn, votesIn } from "./flaky/teammate";
import type { Teammate } from "./flaky/teammate";

vi.mock(import("partyserver"), () => ({
  Server: class {
    public ctx = { setWebSocketAutoResponse: vi.fn<() => void>(), waitUntil: vi.fn<() => void>() };
  },
}));

const SERVER = "../room-server/server";
const ALICE = { name: "Alice", isObserver: false };
const VOTE: ClientMessage = { type: "vote", value: "5" };
const RECONNECTED = 1000;

async function enter() {
  const page = renderHook(() => useRoomConnection("room", ALICE));
  await wait(RECONNECTED);
  function tap(message: ClientMessage) {
    act(() => {
      page.result.current.send(message);
    });
  }
  return { page, tap };
}

describe("a vote when the connection drops", () => {
  let net: FlakyNetwork;
  let bob: Teammate;

  beforeEach(async () => {
    const { PokerRoom } = await vi.importActual<{ PokerRoom: new () => RoomServer }>(SERVER);
    vi.useFakeTimers();
    vi.stubGlobal("WebSocketRequestResponsePair", Array);
    net = flakyNetwork(() => new PokerRoom());
    bob = teammateIn(net);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts again after the server saw you leave", async () => {
    expect.assertions(2);
    const { page, tap } = await enter();
    tap(VOTE);
    await wait(100);
    net.dropAll();
    await wait(RECONNECTED);
    expect(votesIn(page.result.current.room)).toStrictEqual([null, "5"]);
    expect(votesIn(net.room.state)).toStrictEqual([null, "5"]);
    page.unmount();
  });

  it("counts if you tapped it on a connection that had already died", async () => {
    expect.assertions(1);
    const { page, tap } = await enter();
    for (const socket of net.sockets) socket.lifespan = 0;
    tap(VOTE);
    await wait(5000);
    expect(votesIn(net.room.state)).toStrictEqual([null, "5"]);
    page.unmount();
  });

  it.each<[string, ClientMessage, string | null]>([
    ["you changed it", { type: "vote", value: "8" }, "8"],
    ["you took it back", { type: "unvote" }, null],
  ])(
    "ends as you left it if %s on a connection that had already died",
    async (_, change, final) => {
      expect.assertions(2);
      const { page, tap } = await enter();
      tap(VOTE);
      await wait(100);
      for (const socket of net.sockets) socket.lifespan = 0;
      tap(change);
      await wait(10_000);
      expect(votesIn(net.room.state)).toStrictEqual([null, final]);
      expect(votesIn(page.result.current.room)).toStrictEqual([null, final]);
      page.unmount();
    },
  );

  it("stays gone if you switched to observing and back on a connection that had already died", async () => {
    expect.assertions(2);
    const { page, tap } = await enter();
    tap(VOTE);
    await wait(100);
    for (const socket of net.sockets) socket.lifespan = 0;
    tap({ type: "setObserver", isObserver: true });
    tap({ type: "setObserver", isObserver: false });
    await wait(10_000);
    expect(votesIn(net.room.state)).toStrictEqual([null, null]);
    expect(votesIn(page.result.current.room)).toStrictEqual([null, null]);
    page.unmount();
  });

  it.each<[string, ClientMessage]>([
    ["you took it back", { type: "unvote" }],
    ["you changed role", { type: "setObserver", isObserver: true }],
  ])("stays gone if %s", async (_, change) => {
    expect.assertions(1);
    const { page, tap } = await enter();
    tap(VOTE);
    await wait(100);
    tap(change);
    await wait(100);
    net.dropAll();
    await wait(RECONNECTED);
    expect(votesIn(net.room.state)).toStrictEqual([null, null]);
    page.unmount();
  });

  it.each<[string, object[]]>([
    ["a new round", [{ type: "reveal" }, { type: "newRound" }]],
    ["a new deck", [{ type: "changeDeck", deck: "tshirt" }]],
  ])("never lands in %s", async (_, steps) => {
    expect.assertions(1);
    const { page, tap } = await enter();
    tap(VOTE);
    await wait(100);
    net.dropAll();
    await wait(30);
    for (const step of steps) net.teammateSays(bob.line, step);
    await wait(RECONNECTED);
    expect(votesIn(net.room.state)).toStrictEqual([null, null]);
    page.unmount();
  });
});

describe("a flipped card when the connection drops", () => {
  let net: FlakyNetwork;
  let bob: Teammate;

  async function flipTogether() {
    const { page, tap } = await enter();
    tap(VOTE);
    net.teammateSays(bob.line, { type: "vote", value: "8" });
    await wait(3000);
    return { page, tap };
  }

  beforeEach(async () => {
    const { PokerRoom } = await vi.importActual<{ PokerRoom: new () => RoomServer }>(SERVER);
    vi.useFakeTimers();
    vi.stubGlobal("WebSocketRequestResponsePair", Array);
    net = flakyNetwork(() => new PokerRoom());
    bob = teammateIn(net);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is back in the result every time you are", async () => {
    expect.assertions(4);
    const { page } = await flipTogether();
    async function dropAndReturn() {
      net.dropAll();
      await wait(100);
      expect(votesIn(net.room.state)).toStrictEqual(["8"]);
      await wait(RECONNECTED);
      expect(votesIn(page.result.current.room)).toStrictEqual(["8", "5"]);
    }
    await dropAndReturn();
    await dropAndReturn();
    page.unmount();
  });

  it("is still yours for the undo when it came back before a new round", async () => {
    expect.assertions(2);
    const { page, tap } = await flipTogether();
    net.dropAll();
    await wait(RECONNECTED);
    tap({ type: "newRound" });
    await wait(100);
    expect(votesIn(net.room.state)).toStrictEqual([null, null]);
    tap({ type: "restoreRound" });
    await wait(100);
    net.dropAll();
    await wait(RECONNECTED);
    expect(votesIn(page.result.current.room)).toStrictEqual(["8", "5"]);
    page.unmount();
  });

  it.each<[string, object[]]>([
    ["a new round", [{ type: "newRound" }]],
    ["the next result", [{ type: "newRound" }, { type: "reveal" }]],
    ["an undone round", [{ type: "newRound" }, { type: "restoreRound" }]],
    ["a new deck", [{ type: "changeDeck", deck: "tshirt" }]],
  ])("doesn't follow you into %s that started while you were away", async (_, steps) => {
    expect.assertions(1);
    const { page } = await flipTogether();
    net.dropAll();
    await wait(30);
    for (const step of steps) net.teammateSays(bob.line, step);
    await wait(RECONNECTED);
    expect(votesIn(net.room.state)[1]).toBeNull();
    page.unmount();
  });

  it("goes when you leave on purpose, even if you come back", async () => {
    expect.assertions(2);
    const { page } = await flipTogether();
    page.unmount();
    await wait(100);
    expect(votesIn(net.room.state)).toStrictEqual(["8"]);
    const { page: again } = await enter();
    expect(votesIn(net.room.state)).toStrictEqual(["8", null]);
    again.unmount();
  });

  it("goes for good when you switch to observing", async () => {
    expect.assertions(2);
    const { page, tap } = await flipTogether();
    net.dropAll();
    tap({ type: "setObserver", isObserver: true });
    await wait(RECONNECTED);
    expect(votesIn(net.room.state)).toStrictEqual(["8", null]);
    tap({ type: "setObserver", isObserver: false });
    await wait(100);
    net.dropAll();
    await wait(RECONNECTED);
    expect(votesIn(net.room.state)).toStrictEqual(["8", null]);
    page.unmount();
  });
});

describe("the vote to send again", () => {
  it.each<[RoomState["phase"], ClientMessage | null]>([
    ["voting", { type: "vote", value: "5", round: 7 }],
    ["revealed", null],
  ])("while the room is %s", (phase, expected) => {
    const participants = { me: { id: "me", name: "Alice", isObserver: false, vote: null } };
    const room: RoomState = { ...createRoom(), participants, phase, round: 7 };
    expect(voteToSendAgain({ value: "5", round: 7 }, room, "me")).toStrictEqual(expected);
  });
});
