import { useCallback, useEffect, useReducer } from "react";

import { applyMessage } from "../lib/room";
import type { ClientMessage, RoomState } from "../lib/types";

const CONFIRM_MS = 5000;

export type OwnTap = Exclude<ClientMessage, { type: "join" | "reveal" }>;

export interface OwnTapsState {
  confirmed: RoomState | null;
  selfId: string;
  waiting: OwnTap[];
  shown: RoomState | null;
}

export type OwnTapsAction =
  | { type: "received"; room: RoomState }
  | { type: "sent"; selfId: string; tap: OwnTap }
  | { type: "forget" };

export const NOTHING_YET: OwnTapsState = {
  confirmed: null,
  selfId: "",
  waiting: [],
  shown: null,
};

export function isShownAtOnce(message: ClientMessage): message is OwnTap {
  return message.type !== "join" && message.type !== "reveal";
}

function withTap(room: RoomState, selfId: string, tap: OwnTap): RoomState {
  const next = applyMessage(room, selfId, tap);
  return tap.type === "setObserver" && next !== room ? { ...next, phase: room.phase } : next;
}

function isVoteIn(room: RoomState, selfId: string, tap: OwnTap | undefined): boolean {
  const vote = room.participants[selfId]?.vote;
  if (tap?.type === "vote") return vote === tap.value;
  return tap?.type === "unvote" && vote === null;
}

function received(state: OwnTapsState, room: RoomState): OwnTapsState {
  const { selfId, waiting } = state;
  const answered = isVoteIn(room, selfId, waiting[0]) ? 1 : 0;
  const left: OwnTap[] = [];
  let shown = room;
  for (const tap of waiting.slice(answered)) {
    const next = withTap(shown, selfId, tap);
    if (next !== shown) left.push(tap);
    shown = next;
  }
  return {
    ...state,
    confirmed: room,
    waiting: left.length === waiting.length ? waiting : left,
    shown,
  };
}

function sent(state: OwnTapsState, selfId: string, tap: OwnTap): OwnTapsState {
  if (state.shown === null) return state;
  const shown = withTap(state.shown, selfId, tap);
  if (shown === state.shown) return state;
  return { ...state, selfId, waiting: [...state.waiting, tap], shown };
}

export function ownTapsReducer(state: OwnTapsState, action: OwnTapsAction): OwnTapsState {
  switch (action.type) {
    case "received": {
      return received(state, action.room);
    }
    case "sent": {
      return sent(state, action.selfId, action.tap);
    }
    case "forget": {
      return state.waiting.length === 0 ? state : { ...state, waiting: [], shown: state.confirmed };
    }
    default: {
      return state;
    }
  }
}

export function useRoomWithOwnTaps(): {
  room: RoomState | null;
  confirmed: RoomState | null;
  setRoom: (room: RoomState) => void;
  showOwnTap: (selfId: string, message: ClientMessage) => void;
  forgetOwnTaps: () => void;
} {
  const [{ shown, confirmed, waiting }, dispatch] = useReducer(ownTapsReducer, NOTHING_YET);

  const setRoom = useCallback((room: RoomState) => {
    dispatch({ type: "received", room });
  }, []);
  const showOwnTap = useCallback((selfId: string, message: ClientMessage) => {
    if (isShownAtOnce(message)) dispatch({ type: "sent", selfId, tap: message });
  }, []);
  const forgetOwnTaps = useCallback(() => {
    dispatch({ type: "forget" });
  }, []);

  const [oldest] = waiting;
  useEffect(() => {
    const timer = oldest === undefined ? null : setTimeout(forgetOwnTaps, CONFIRM_MS);
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  }, [oldest, forgetOwnTaps]);

  return { room: shown, confirmed, setRoom, showOwnTap, forgetOwnTaps };
}
