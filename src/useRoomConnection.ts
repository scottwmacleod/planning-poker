import { useCallback, useEffect, useRef, useState } from "react";

import { applyMessage } from "../lib/room";
import type { ClientMessage, Phase, RoomState } from "../lib/types";
import { trackRoomJoined, trackSent } from "./analytics";
import { keptVote, voteToSendAgain } from "./keptVote";
import type { KeptVote } from "./keptVote";
import { changesSinceJoin, tapsToSend, useNewRoom } from "./newRoom";
import type { NewRoom } from "./newRoom";
import { useRoomWithOwnTaps } from "./ownTaps";
import { RoomSocket } from "./roomSocket";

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
  confirmedPhase: Phase | null;
  selfId: string;
  full: boolean;
  unreachable: boolean;
  reconnecting: boolean;
  retry: () => void;
  send: (...messages: ClientMessage[]) => void;
}

function joinMessage(identity: Identity): ClientMessage {
  return { type: "join", ...identity };
}

const FOR_ANY_ROUND = new Set<ClientMessage["type"]>(["join", "rename", "setObserver", "setTopic"]);

function inRound(message: ClientMessage, round: number | undefined): ClientMessage {
  return FOR_ANY_ROUND.has(message.type) ? message : { ...message, round };
}

export function useRoomConnection(id: string, identity: Identity | null): RoomConnection {
  const { roomBeforeJoin, ownId, tapBeforeJoin, joinedNewRoom } = useNewRoom(
    id,
    identity && joinMessage(identity),
  );
  const { room, confirmed, setRoom, showOwnTap, forgetOwnTaps } = useRoomWithOwnTaps();
  const [selfId, setSelfId] = useState(ownId ?? "");
  const [full, setFull] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const unreachableTimer = useRef<Timer>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const reconnectingTimer = useRef<Timer>(null);
  const socketRef = useRef<RoomSocket | null>(null);
  const openId = useRef<string | null>(null);
  const lastSent = useRef<Identity | null>(null);
  const topicWhileClosed = useRef<ClientMessage | null>(null);
  const joinStart = useRef<number | null>(null);
  const joinSent = useRef<ClientMessage | null>(null);
  const roomWithoutMe = useRef<RoomState | null>(null);
  const waitingForAnswer = useRef(ownId === undefined);
  const vote = useRef<KeptVote | null>(null);
  const rejoining = useRef(false);

  const name = identity?.name;
  const isObserver = identity?.isObserver ?? false;

  const showMeInRoom = useCallback(() => {
    const seen = roomWithoutMe.current;
    if (!waitingForAnswer.current || !seen || !joinSent.current || openId.current === null) return;
    setRoom(applyMessage(seen, openId.current, joinSent.current));
  }, [setRoom]);

  useEffect(() => {
    function showConnected() {
      stopTimer(reconnectingTimer);
      setReconnecting(false);
    }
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
    function catchUp(newRoom: NewRoom, joined: RoomState) {
      const me = newRoom.selfId;
      let latest = joined;
      function sendNow(message: ClientMessage) {
        trackSent(latest, me, message);
        vote.current = keptVote(vote.current, message);
        socketRef.current?.send(message);
        showOwnTap(me, message);
        latest = applyMessage(latest, me, message);
      }
      setRoom(joined);
      for (const change of changesSinceJoin(newRoom, joined)) sendNow(change);
      for (const tap of tapsToSend(newRoom, latest)) sendNow(inRound(tap, joined.round));
    }
    function sendVoteAgain(joined: RoomState) {
      const me = openId.current;
      const again = me === null ? null : voteToSendAgain(vote.current, joined, me);
      if (me === null || again === null) return;
      socketRef.current?.send(again);
      showOwnTap(me, again);
    }
    const socket = new RoomSocket(id, ownId, {
      onOpen: (socketId) => {
        openId.current = socketId;
        setSelfId(socketId);
        if (!lastSent.current) return [];
        const join = joinMessage(lastSent.current);
        joinSent.current = join;
        const topic = topicWhileClosed.current;
        topicWhileClosed.current = null;
        return topic ? [join, topic] : [join];
      },
      onStateBeforeJoin: (next) => {
        roomWithoutMe.current = next;
        showMeInRoom();
      },
      onState: (next) => {
        waitingForAnswer.current = false;
        const started = joinStart.current;
        if (started !== null) {
          joinStart.current = null;
          stopTimer(unreachableTimer);
          setUnreachable(false);
          trackRoomJoined(id, performance.now() - started);
        }
        showConnected();
        const newRoom = joinedNewRoom();
        if (newRoom) catchUp(newRoom, next);
        else setRoom(next);
        if (!newRoom && rejoining.current) sendVoteAgain(next);
        rejoining.current = false;
      },
      onAnswer: showConnected,
      onSilent: showReconnectingSoon,
      onLost: () => {
        openId.current = null;
        rejoining.current = true;
        roomWithoutMe.current = null;
        forgetOwnTaps();
        showReconnectingSoon();
      },
      onFull: () => {
        stopTimer(unreachableTimer);
        setFull(true);
      },
      onRefused: () => {
        if (joinStart.current === null) return;
        stopTimer(unreachableTimer);
        setUnreachable(true);
      },
    });
    function backOnline() {
      socket.backOnline();
    }
    socketRef.current = socket;
    globalThis.addEventListener("offline", showReconnectingSoon);
    globalThis.addEventListener("online", backOnline);
    return () => {
      globalThis.removeEventListener("offline", showReconnectingSoon);
      globalThis.removeEventListener("online", backOnline);
      socket.close();
      stopTimer(unreachableTimer);
      stopTimer(reconnectingTimer);
      openId.current = null;
    };
  }, [id, ownId, setRoom, showMeInRoom, showOwnTap, forgetOwnTaps, joinedNewRoom]);

  useEffect(() => {
    if (name === undefined) return;
    const joining = { name, isObserver };
    lastSent.current = joining;
    joinStart.current = performance.now();
    const join = joinMessage(joining);
    tapBeforeJoin(join);
    armTimer(unreachableTimer, () => {
      setUnreachable(true);
    });
    if (openId.current === null) return;
    joinSent.current = join;
    socketRef.current?.send(join);
    showMeInRoom();
  }, [name, isObserver, tapBeforeJoin, showMeInRoom]);

  function retry() {
    setUnreachable(false);
    armTimer(unreachableTimer, () => {
      setUnreachable(true);
    });
    socketRef.current?.replace();
  }

  function sendOne(tapped: ClientMessage, before: RoomState | null) {
    const message = inRound(tapped, room?.round);
    const sent = lastSent.current;
    if (sent) {
      if (message.type === "rename") lastSent.current = { ...sent, name: message.name };
      if (message.type === "setObserver") {
        lastSent.current = { ...sent, isObserver: message.isObserver };
      }
    }
    if (tapBeforeJoin(tapped)) return;
    if (message.type === "setTopic" && openId.current === null) topicWhileClosed.current = message;
    if (before) trackSent(before, selfId, message);
    vote.current = keptVote(vote.current, message);
    socketRef.current?.send(message);
    if (openId.current !== null && navigator.onLine) showOwnTap(selfId, message);
  }

  function send(...messages: ClientMessage[]) {
    let latest = room;
    for (const message of messages) {
      sendOne(message, latest);
      if (latest) latest = applyMessage(latest, selfId, message);
    }
  }

  return {
    room: room ?? roomBeforeJoin,
    confirmedPhase: (confirmed ?? roomBeforeJoin)?.phase ?? null,
    selfId,
    full,
    unreachable,
    reconnecting,
    retry,
    send,
  };
}
