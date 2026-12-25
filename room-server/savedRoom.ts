import { isCard, isDeck } from "../lib/cards";
import type { Deck, Participant, Phase, RoomState } from "../lib/types";
import { readObserving } from "./observerWords";

export interface SavedRoom {
  phase: Phase;
  deck: Deck;
  topic: string;
  round: number;
  canUndoRound: boolean;
  lastVote: string | null;
  position: number;
  participant: Omit<Participant, "id"> | null;
}

export interface SavedConnection {
  id: string;
  saved: SavedRoom;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function hasJoined(value: unknown): boolean {
  return !isObject(value) || value.joined !== false;
}

function isPhase(value: unknown): value is Phase {
  return value === "voting" || value === "countdown" || value === "revealed";
}

function isVote(deck: Deck, value: unknown): value is string | null {
  return value === null || (typeof value === "string" && isCard(deck, value));
}

function readParticipant(deck: Deck, value: unknown): SavedRoom["participant"] | undefined {
  if (value === null) return null;
  if (!isObject(value)) return undefined;
  const { name, vote } = value;
  const isObserver = readObserving(value);
  if (typeof name !== "string" || isObserver === undefined) return undefined;
  return isVote(deck, vote) ? { name, isObserver, vote } : undefined;
}

export function readSaved(value: unknown): SavedRoom | null {
  if (!isObject(value)) return null;
  const { phase, deck, canUndoRound, lastVote, position } = value;
  if (!isPhase(phase) || !isDeck(deck) || !isVote(deck, lastVote)) return null;
  if (typeof canUndoRound !== "boolean" || typeof position !== "number") return null;
  const participant = readParticipant(deck, value.participant);
  if (participant === undefined) return null;
  const topic = typeof value.topic === "string" ? value.topic : "";
  const round = typeof value.round === "number" ? value.round : 0;
  return { phase, deck, topic, round, canUndoRound, lastVote, position, participant };
}

function own<T>(record: Record<string, T> | null, id: string): T | null {
  return record !== null && Object.hasOwn(record, id) ? (record[id] ?? null) : null;
}

export function saveFor(room: RoomState, id: string): SavedRoom {
  const participant = own(room.participants, id);
  return {
    phase: room.phase,
    deck: room.deck,
    topic: room.topic,
    round: room.round,
    canUndoRound: room.lastRound !== null,
    lastVote: own(room.lastRound, id),
    position: Object.keys(room.participants).indexOf(id),
    participant: participant && {
      name: participant.name,
      isObserver: participant.isObserver,
      vote: participant.vote,
    },
  };
}

export function putBack(room: RoomState, { id, saved }: SavedConnection): RoomState {
  const { participant, lastVote } = saved;
  return {
    ...room,
    participants:
      participant === null || Object.hasOwn(room.participants, id)
        ? room.participants
        : { ...room.participants, [id]: { id, ...participant } },
    lastRound:
      room.lastRound === null || lastVote === null
        ? room.lastRound
        : { ...room.lastRound, [id]: lastVote },
  };
}

export function restoreRoom(connections: SavedConnection[]): RoomState | null {
  const [first] = connections;
  if (first === undefined) return null;
  const { phase, deck, topic, round, canUndoRound } = first.saved;
  const inOrder = [...connections];
  inOrder.sort((a, b) => a.saved.position - b.saved.position);
  let room: RoomState = {
    participants: {},
    phase,
    deck,
    lastRound: canUndoRound ? {} : null,
    topic,
    round,
  };
  for (const connection of inOrder) room = putBack(room, connection);
  return room;
}
