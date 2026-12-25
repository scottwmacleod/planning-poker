import { act, renderHook } from "@testing-library/react";

import { applyMessage, createRoom } from "../../lib/room";
import { DECKS } from "../../lib/types";
import type { ClientMessage, RoomState } from "../../lib/types";
import { rememberNewRoom } from "../../src/newRoom";
import { useRoomConnection } from "../../src/useRoomConnection";
import type { RoomConnection } from "../../src/useRoomConnection";
import { numbers, wait } from "./clock";
import { newLine } from "./line";
import type { FlakyNetwork } from "./network";

export function newRoomId(net: FlakyNetwork, id: string): string {
  net.pageCreatedRoom = true;
  rememberNewRoom(id);
  return id;
}

function yours(room: RoomState | null, selfId: string): string {
  return JSON.stringify([room?.participants[selfId], room?.topic]);
}

interface NewRoomTaps {
  tapAway: (count: number) => Promise<void>;
  screensOutOfTurn: () => string[];
  expected: () => RoomState;
  current: () => RoomConnection;
  leave: () => void;
}

export function tapInNewRoom(net: FlakyNetwork, seed: number): NewRoomTaps {
  const below = numbers(seed);
  const bob = newLine("bob");
  net.delay = below(700) + 5;
  const { room } = net;
  const hear = room.onMessage.bind(room);
  room.onMessage = (line, raw) => {
    hear(line, raw);
    if (room.getConnections().includes(bob)) return;
    net.connect(bob);
    net.teammateSays(bob, { type: "join", name: "Bob", isObserver: false });
  };

  const id = newRoomId(net, `tapped-${seed}`);
  const screens: string[] = [];
  const page = renderHook(() => {
    const connection = useRoomConnection(id, { name: "Alice", isObserver: false });
    screens.push(yours(connection.room, connection.selfId));
    return connection;
  });
  const { selfId } = page.result.current;
  let expected = applyMessage(createRoom(), selfId, {
    type: "join",
    name: "Alice",
    isObserver: false,
  });
  const screensDue = [yours(expected, selfId)];

  function tap(count: number): void {
    const vote: ClientMessage = { type: "vote", value: DECKS.fibonacci[below(8)] ?? "?" };
    const others: ClientMessage[] = [
      { type: "unvote" },
      { type: "rename", name: `Alice ${count}` },
      { type: "setTopic", topic: `Ticket ${count}` },
      { type: "setObserver", isObserver: below(2) === 0 },
    ];
    const message = others[below(7)] ?? vote;
    page.result.current.send(message);
    expected = applyMessage(expected, selfId, message);
    screensDue.push(yours(expected, selfId));
  }

  async function tapAway(count: number): Promise<void> {
    act(() => {
      tap(count);
    });
    await wait([5, 50, 300, 800][below(4)] ?? 5);
    if (count > 1) await tapAway(count - 1);
  }

  function screensOutOfTurn(): string[] {
    let next = 0;
    return screens.filter((screen) => {
      while (next < screensDue.length && screensDue[next] !== screen) next += 1;
      return next === screensDue.length;
    });
  }

  return {
    tapAway,
    screensOutOfTurn,
    expected: () => expected,
    current: () => page.result.current,
    leave: page.unmount,
  };
}
