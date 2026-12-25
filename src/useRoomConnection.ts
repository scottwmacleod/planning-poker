import { PartySocket } from "partysocket";
import { useEffect, useRef, useState } from "react";

import { ROOM_FULL_CODE } from "../lib/types";
import type { ClientMessage, RoomState, ServerMessage } from "../lib/types";
import { trackRoomJoined, trackSent } from "./analytics";
import { useRoomWithOwnVote } from "./ownVote";
import { roomServerHost } from "./roomServer";

const UNREACHABLE_AFTER_MS = 8000;
const RECONNECTING_AFTER_MS = 1000;

type Timer = ReturnType<typeof setTimeout> | null;

function stopTimer(timer: { current: Timer }) {
  if (timer.current !== null) clearTimeout(timer.current);
  timer.current = null;
}

function armTimer(timer: { current: Timer }, onTimeout: () => void, ms = UNREACHABLE_AFTER_MS) {
  stopTimer(timer);
  timer.current = setTimeout(onTimeout, ms);
}

export interface Identity {
  name: string;
  isObserver: boolean;
}

export interface RoomConnection {
  room: RoomState | null;
  selfId: string;
  full: boolean;
  unreachable: boolean;
  reconnecting: boolean;
  retry: () => void;
  send: (message: ClientMessage) => void;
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
  onOpen: (socketId: string) => ClientMessage[];
  onState: (room: RoomState) => void;
  onFull: () => void;
}

function openRoomSocket(id: string, events: SocketEvents, selfId?: string): PartySocket {
  const host = roomServerHost({
    NEXT_PUBLIC_ROOM_SERVER_HOST: import.meta.env.NEXT_PUBLIC_ROOM_SERVER_HOST,
    NEXT_PUBLIC_PARTYKIT_HOST: import.meta.env.NEXT_PUBLIC_PARTYKIT_HOST,
  });
  const socket = new PartySocket({ host, room: id, id: selfId, minReconnectionDelay: 300 });

  socket.addEventListener("open", () => {
    for (const message of events.onOpen(socket.id)) socket.send(JSON.stringify(message));
  });

  socket.addEventListener("close", (e: CloseEvent) => {
    if (e.code !== ROOM_FULL_CODE) return;
    socket.close();
    events.onFull();
  });

  socket.addEventListener("message", (e: MessageEvent<string>) => {
    const data = parseFrame(e.data);
    if (!isStateMessage(data) || !(socket.id in data.participants)) return;
    events.onState(data);
  });

  return socket;
}

function joinMessage(identity: Identity): ClientMessage {
  return { type: "join", ...identity };
}

export function useRoomConnection(id: string, identity: Identity | null): RoomConnection {
  const { room, setRoom, showOwnVote, forgetOwnVote } = useRoomWithOwnVote();
  const [selfId, setSelfId] = useState("");
  const [full, setFull] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const unreachableTimer = useRef<Timer>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const reconnectingTimer = useRef<Timer>(null);
  const socketRef = useRef<PartySocket | null>(null);
  const reconnectRef = useRef<(() => void) | null>(null);
  const openRef = useRef(false);
  const lastSent = useRef<Identity | null>(null);
  const topicWhileClosed = useRef<ClientMessage | null>(null);
  const joinStart = useRef<number | null>(null);

  const name = identity?.name;
  const isObserver = identity?.isObserver ?? false;

  useEffect(() => {
    let refused = false;
    const events: SocketEvents = {
      onOpen: (socketId) => {
        openRef.current = true;
        setSelfId(socketId);
        if (!lastSent.current) return [];
        const topic = topicWhileClosed.current;
        topicWhileClosed.current = null;
        return topic ? [joinMessage(lastSent.current), topic] : [joinMessage(lastSent.current)];
      },
      onState: (next) => {
        const started = joinStart.current;
        if (started !== null) {
          joinStart.current = null;
          stopTimer(unreachableTimer);
          setUnreachable(false);
          trackRoomJoined(id, performance.now() - started);
        }
        stopTimer(reconnectingTimer);
        setReconnecting(false);
        setRoom(next);
      },
      onFull: () => {
        stopTimer(unreachableTimer);
        refused = true;
        setFull(true);
      },
    };
    function showReconnectingSoon() {
      if (reconnectingTimer.current === null) {
        armTimer(
          reconnectingTimer,
          () => {
            reconnectingTimer.current = null;
            setReconnecting(true);
          },
          RECONNECTING_AFTER_MS,
        );
      }
    }
    function socketClosed() {
      openRef.current = false;
      forgetOwnVote();
      showReconnectingSoon();
    }
    let socket = openRoomSocket(id, events);
    socket.addEventListener("close", socketClosed);
    socketRef.current = socket;
    function replaceSocket() {
      const old = socket;
      old.removeEventListener("close", socketClosed);
      old.close();
      socketClosed();
      socket = openRoomSocket(id, events, old.id);
      socket.addEventListener("close", socketClosed);
      socketRef.current = socket;
      for (const message of old.drainQueuedMessages()) socket.send(message);
    }
    function backOnline() {
      if (refused) return;
      if (socket.readyState === WebSocket.OPEN) {
        stopTimer(reconnectingTimer);
        setReconnecting(false);
      } else {
        replaceSocket();
      }
    }
    reconnectRef.current = replaceSocket;
    globalThis.addEventListener("offline", showReconnectingSoon);
    globalThis.addEventListener("online", backOnline);
    return () => {
      socket.removeEventListener("close", socketClosed);
      stopTimer(unreachableTimer);
      stopTimer(reconnectingTimer);
      globalThis.removeEventListener("offline", showReconnectingSoon);
      globalThis.removeEventListener("online", backOnline);
      openRef.current = false;
      socket.close();
    };
  }, [id, setRoom, forgetOwnVote]);

  useEffect(() => {
    if (name === undefined) return;
    const joining = { name, isObserver };
    lastSent.current = joining;
    joinStart.current = performance.now();
    armTimer(unreachableTimer, () => {
      setUnreachable(true);
    });
    if (openRef.current) socketRef.current?.send(JSON.stringify(joinMessage(joining)));
  }, [name, isObserver]);

  function retry() {
    setUnreachable(false);
    armTimer(unreachableTimer, () => {
      setUnreachable(true);
    });
    reconnectRef.current?.();
  }

  function send(message: ClientMessage) {
    const sent = lastSent.current;
    if (sent) {
      if (message.type === "rename") lastSent.current = { ...sent, name: message.name };
      if (message.type === "setObserver") {
        lastSent.current = { ...sent, isObserver: message.isObserver };
      }
    }
    if (message.type === "setTopic" && !openRef.current) topicWhileClosed.current = message;
    if (room) trackSent(room, selfId, message);
    socketRef.current?.send(JSON.stringify(message));
    if (openRef.current) showOwnVote(selfId, message);
  }

  return { room, selfId, full, unreachable, reconnecting, retry, send };
}
