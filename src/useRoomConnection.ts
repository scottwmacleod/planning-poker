import { PartySocket } from "partysocket";
import { useEffect, useRef, useState } from "react";

import { ROOM_FULL_CODE } from "../lib/limits";
import type { ClientMessage, RoomState, ServerMessage } from "../lib/types";
import { trackRoomJoined, trackSent } from "./analytics";

export interface Identity {
  name: string;
  isSpectator: boolean;
}

export interface RoomConnection {
  room: RoomState | null;
  selfId: string;
  full: boolean;
  send: (message: ClientMessage) => void;
}

function roomServerHost(): string {
  return (
    import.meta.env.NEXT_PUBLIC_ROOM_SERVER_HOST ??
    import.meta.env.NEXT_PUBLIC_PARTYKIT_HOST ??
    "localhost:1999"
  );
}

function parseFrame(raw: string): unknown {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed;
  } catch {
    return null;
  }
}

function isStateMessage(data: unknown): data is ServerMessage {
  return typeof data === "object" && data !== null && "type" in data && data.type === "state";
}

interface SocketEvents {
  onOpen: (socketId: string) => ClientMessage;
  onState: (room: RoomState) => void;
  onFull: () => void;
}

function openRoomSocket(
  id: string,
  events: SocketEvents,
): { socket: PartySocket; close: () => void } {
  const socket = new PartySocket({ host: roomServerHost(), room: id });

  socket.addEventListener("open", () => {
    socket.send(JSON.stringify(events.onOpen(socket.id)));
  });

  socket.addEventListener("close", (e: CloseEvent) => {
    if (e.code !== ROOM_FULL_CODE) return;
    socket.close();
    events.onFull();
  });

  socket.addEventListener("message", (e: MessageEvent<string>) => {
    const data = parseFrame(e.data);
    if (!isStateMessage(data)) return;
    events.onState({ participants: data.participants, phase: data.phase, deck: data.deck });
  });

  return {
    socket,
    close: () => {
      socket.close();
    },
  };
}

export function useRoomConnection(id: string, identity: Identity | null): RoomConnection {
  const [room, setRoom] = useState<RoomState | null>(null);
  const [selfId, setSelfId] = useState("");
  const [full, setFull] = useState(false);
  const socketRef = useRef<PartySocket | null>(null);
  const lastSent = useRef<Identity | null>(null);
  const roomRef = useRef<RoomState | null>(null);
  const selfIdRef = useRef("");

  const name = identity?.name;
  const isSpectator = identity?.isSpectator ?? false;

  useEffect(() => {
    function connect(joining: Identity) {
      lastSent.current = joining;
      let joined = false;
      const connectStart = performance.now();
      const connection = openRoomSocket(id, {
        onOpen: (socketId) => {
          selfIdRef.current = socketId;
          setSelfId(socketId);
          return { type: "join", ...(lastSent.current ?? joining) };
        },
        onState: (next) => {
          if (!joined) {
            joined = true;
            trackRoomJoined(id, performance.now() - connectStart);
          }
          roomRef.current = next;
          setRoom(next);
        },
        onFull: () => {
          setFull(true);
        },
      });
      socketRef.current = connection.socket;
      return connection.close;
    }
    return name === undefined ? undefined : connect({ name, isSpectator });
  }, [id, name, isSpectator]);

  function send(message: ClientMessage) {
    const sent = lastSent.current;
    if (sent && message.type === "rename") lastSent.current = { ...sent, name: message.name };
    if (sent && message.type === "setSpectator") {
      lastSent.current = { ...sent, isSpectator: message.isSpectator };
    }
    if (roomRef.current) trackSent(roomRef.current, selfIdRef.current, message);
    socketRef.current?.send(JSON.stringify(message));
  }

  return { room, selfId, full, send };
}
