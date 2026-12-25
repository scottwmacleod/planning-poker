import { isCard } from "./cards";
import { HIDDEN_VOTE } from "./types";
import type { ClientMessage, Participant, RoomState } from "./types";

const MAX_NAME_LENGTH = 24;
const MAX_TOPIC_LENGTH = 80;

export const UNNUMBERED_ROUND = 0;

function cleanName(value: string): string | null {
  return value.trim().slice(0, MAX_NAME_LENGTH) || null;
}

export function createRoom(): RoomState {
  return {
    participants: {},
    phase: "voting",
    deck: "fibonacci",
    lastRound: null,
    topic: "",
    round: UNNUMBERED_ROUND,
  };
}

export function players(room: Pick<RoomState, "participants">): Participant[] {
  return Object.values(room.participants).filter((p) => !p.isObserver);
}

export function votedCount(room: Pick<RoomState, "participants">): number {
  return players(room).filter((p) => p.vote !== null).length;
}

export function viewFor(room: RoomState, viewerId: string): RoomState {
  if (room.phase === "revealed") return room;
  const participants = Object.fromEntries(
    Object.entries(room.participants).map(([id, p]) => [
      id,
      id === viewerId || p.vote === null ? p : { ...p, vote: HIDDEN_VOTE },
    ]),
  );
  return { ...room, participants };
}

function withParticipant(room: RoomState, participant: Participant): RoomState {
  return { ...room, participants: { ...room.participants, [participant.id]: participant } };
}

function startRound(
  room: RoomState,
  deck: RoomState["deck"],
  lastRound: RoomState["lastRound"] = null,
): RoomState {
  const participants = Object.fromEntries(
    Object.entries(room.participants).map(([id, p]) => [id, { ...p, vote: null }]),
  );
  return { ...room, participants, phase: "voting", deck, lastRound, round: room.round + 1 };
}

function votesOf(room: RoomState): RoomState["lastRound"] {
  const votes = Object.fromEntries(
    Object.values(room.participants).flatMap((p) => (p.vote === null ? [] : [[p.id, p.vote]])),
  );
  return Object.keys(votes).length > 0 ? votes : null;
}

function restoreRound(room: RoomState): RoomState {
  const { lastRound } = room;
  if (lastRound === null || room.phase !== "voting") return room;
  const participants = Object.fromEntries(
    Object.entries(room.participants).map(([id, p]) => [
      id,
      { ...p, vote: p.isObserver ? null : (lastRound[id] ?? null) },
    ]),
  );
  return { ...room, participants, phase: "revealed", lastRound: null };
}

function autoReveal(room: RoomState): RoomState {
  if (room.phase === "revealed") return room;
  const playerCount = players(room).length;
  const allVoted = playerCount > 0 && votedCount(room) === playerCount;
  const phase = allVoted ? "countdown" : "voting";
  return phase === room.phase ? room : { ...room, phase };
}

function castVote(room: RoomState, self: Participant | undefined, value: string): RoomState {
  const canVote = self !== undefined && !self.isObserver && room.phase !== "revealed";
  if (!canVote || !isCard(room.deck, value)) return room;
  return autoReveal({ ...withParticipant(room, { ...self, vote: value }), lastRound: null });
}

function takeVoteBack(room: RoomState, self: Participant | undefined): RoomState {
  const canTakeBack = self !== undefined && self.vote !== null && room.phase !== "revealed";
  if (!canTakeBack) return room;
  return autoReveal(withParticipant(room, { ...self, vote: null }));
}

function rename(room: RoomState, self: Participant | undefined, raw: string): RoomState {
  const name = cleanName(raw);
  if (!self || name === null || name === self.name) return room;
  return withParticipant(room, { ...self, name });
}

function nameRound(room: RoomState, raw: string): RoomState {
  const topic = raw.trim().slice(0, MAX_TOPIC_LENGTH);
  return topic === room.topic ? room : { ...room, topic };
}

function join(
  room: RoomState,
  id: string,
  { name: rawName, isObserver }: Extract<ClientMessage, { type: "join" }>,
): RoomState {
  const name = cleanName(rawName);
  if (name === null) return room;
  const voteSoFar = room.participants[id]?.vote ?? null;
  return autoReveal(
    withParticipant(room, { id, name, isObserver, vote: isObserver ? null : voteSoFar }),
  );
}

export function applyMessage(
  room: RoomState,
  participantId: string,
  message: ClientMessage,
): RoomState {
  if (message.round !== undefined && message.round !== room.round) return room;
  const self = room.participants[participantId];

  switch (message.type) {
    case "join": {
      return join(room, participantId, message);
    }
    case "rename": {
      return rename(room, self, message.name);
    }
    case "setObserver": {
      if (!self || self.isObserver === message.isObserver) return room;
      return autoReveal(
        withParticipant(room, {
          ...self,
          isObserver: message.isObserver,
          vote: null,
        }),
      );
    }
    case "vote": {
      return castVote(room, self, message.value);
    }
    case "unvote": {
      return takeVoteBack(room, self);
    }
    case "reveal": {
      return room.phase === "revealed" ? room : { ...room, phase: "revealed" };
    }
    case "newRound": {
      if (room.phase !== "revealed") return room;
      return startRound(room, room.deck, votesOf(room));
    }
    case "restoreRound": {
      return restoreRound(room);
    }
    case "changeDeck": {
      return startRound(room, message.deck);
    }
    case "setTopic": {
      return self ? nameRound(room, message.topic) : room;
    }
    default: {
      return room;
    }
  }
}

export function leave(room: RoomState, participantId: string): RoomState {
  if (!Object.hasOwn(room.participants, participantId)) return room;
  const { [participantId]: _left, ...participants } = room.participants;
  return autoReveal({ ...room, participants });
}
