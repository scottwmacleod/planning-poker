import { nanoid } from "nanoid";
import { useCallback, useRef, useState } from "react";

import { applyMessage, createRoom, votedCount } from "../lib/room";
import type { ClientMessage, RoomState } from "../lib/types";

export interface NewRoom {
  selfId: string;
  room: RoomState;
  held: ClientMessage[];
}

const notJoinedYet = new Set<string>();

export function rememberNewRoom(roomId: string): void {
  notJoinedYet.add(roomId);
}

const SHOWN_AT_ONCE = new Set<ClientMessage["type"]>([
  "join",
  "rename",
  "setObserver",
  "setTopic",
  "vote",
  "unvote",
]);

export function tapNewRoom(newRoom: NewRoom, message: ClientMessage): NewRoom {
  const { selfId, room, held } = newRoom;
  return SHOWN_AT_ONCE.has(message.type)
    ? { ...newRoom, room: applyMessage(room, selfId, message) }
    : { ...newRoom, held: [...held.filter(({ type }) => type !== message.type), message] };
}

export function changesSinceJoin({ selfId, room }: NewRoom, joined: RoomState): ClientMessage[] {
  const self = room.participants[selfId];
  if (!self) return [];
  const changes: ClientMessage[] = [
    { type: "rename", name: self.name },
    { type: "setObserver", isObserver: self.isObserver },
    { type: "setTopic", topic: room.topic || joined.topic },
  ];
  return changes.filter((message) => applyMessage(joined, selfId, message) !== joined);
}

export function tapsToSend({ selfId, room, held }: NewRoom, joined: RoomState): ClientMessage[] {
  if (Object.keys(joined.participants).length > 1) return [];
  const value = room.participants[selfId]?.vote ?? null;
  const vote: ClientMessage[] = value === null ? [] : [{ type: "vote", value }];
  let latest = joined;
  return [...vote, ...held].filter((message) => {
    if (message.type === "reveal" && votedCount(latest) === 0) return false;
    latest = applyMessage(latest, selfId, message);
    return true;
  });
}

export function useNewRoom(
  id: string,
  join: ClientMessage | null,
): {
  roomBeforeJoin: RoomState | null;
  ownId: string | undefined;
  tapBeforeJoin: (message: ClientMessage) => boolean;
  joinedNewRoom: () => NewRoom | null;
} {
  const [shown, setShown] = useState<NewRoom | null>(() =>
    notJoinedYet.has(id) ? { selfId: nanoid(), room: createRoom(), held: [] } : null,
  );
  const latest = useRef(shown);

  const tapBeforeJoin = useCallback((message: ClientMessage) => {
    if (!latest.current) return false;
    latest.current = tapNewRoom(latest.current, message);
    setShown(latest.current);
    return true;
  }, []);
  const joinedNewRoom = useCallback(() => {
    const newRoom = latest.current;
    latest.current = null;
    notJoinedYet.delete(id);
    return newRoom;
  }, [id]);

  let roomBeforeJoin: RoomState | null = null;
  if (shown && join) {
    const inRoom = Object.hasOwn(shown.room.participants, shown.selfId);
    roomBeforeJoin = inRoom ? shown.room : tapNewRoom(shown, join).room;
  }
  return {
    roomBeforeJoin,
    ownId: shown?.selfId,
    tapBeforeJoin,
    joinedNewRoom,
  };
}
