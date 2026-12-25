import { useCallback, useEffect, useReducer } from "react";

import { applyMessage } from "../lib/room";
import type { ClientMessage, RoomState } from "../lib/types";

const VOTE_CONFIRM_MS = 5000;

type VoteMessage = Extract<ClientMessage, { type: "vote" | "unvote" }>;

export interface OwnTapsState {
  confirmed: RoomState | null;
  selfId: string;
  waiting: VoteMessage[];
  shown: RoomState | null;
}

export type OwnTapsAction =
  | { type: "received"; room: RoomState }
  | { type: "sent"; selfId: string; message: VoteMessage }
  | { type: "forget" };

export const NOTHING_YET: OwnTapsState = {
  confirmed: null,
  selfId: "",
  waiting: [],
  shown: null,
};

function voteAfter(message: VoteMessage): string | null {
  return message.type === "vote" ? message.value : null;
}

function received(state: OwnTapsState, room: RoomState): OwnTapsState {
  const { selfId, waiting } = state;
  const [oldest] = waiting;
  const answered =
    oldest !== undefined && room.participants[selfId]?.vote === voteAfter(oldest) ? 1 : 0;
  const left: VoteMessage[] = [];
  let shown = room;
  for (const message of waiting.slice(answered)) {
    const next = applyMessage(shown, selfId, message);
    if (next !== shown) left.push(message);
    shown = next;
  }
  return {
    ...state,
    confirmed: room,
    waiting: left.length === waiting.length ? waiting : left,
    shown,
  };
}

function sent(state: OwnTapsState, selfId: string, message: VoteMessage): OwnTapsState {
  if (state.shown === null) return state;
  const shown = applyMessage(state.shown, selfId, message);
  if (shown === state.shown) return state;
  return { ...state, selfId, waiting: [...state.waiting, message], shown };
}

export function ownTapsReducer(state: OwnTapsState, action: OwnTapsAction): OwnTapsState {
  switch (action.type) {
    case "received": {
      return received(state, action.room);
    }
    case "sent": {
      return sent(state, action.selfId, action.message);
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
  setRoom: (room: RoomState) => void;
  showOwnTap: (selfId: string, message: ClientMessage) => void;
  forgetOwnTaps: () => void;
} {
  const [{ shown, waiting }, dispatch] = useReducer(ownTapsReducer, NOTHING_YET);

  const setRoom = useCallback((room: RoomState) => {
    dispatch({ type: "received", room });
  }, []);
  const showOwnTap = useCallback((selfId: string, message: ClientMessage) => {
    if (message.type === "vote" || message.type === "unvote") {
      dispatch({ type: "sent", selfId, message });
    }
  }, []);
  const forgetOwnTaps = useCallback(() => {
    dispatch({ type: "forget" });
  }, []);

  const [oldest] = waiting;
  useEffect(() => {
    const timer = oldest === undefined ? null : setTimeout(forgetOwnTaps, VOTE_CONFIRM_MS);
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  }, [oldest, forgetOwnTaps]);

  return { room: shown, setRoom, showOwnTap, forgetOwnTaps };
}
