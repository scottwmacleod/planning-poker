import { isCard } from "./cards";
import type { ClientMessage, Participant, RoomState } from "./types";

const MAX_NAME_LENGTH = 24;

function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.trim().slice(0, MAX_NAME_LENGTH) || null;
}

export function createRoom(): RoomState {
  return { participants: {}, phase: "voting", deck: "fibonacci" };
}

export function players(room: Pick<RoomState, "participants">): Participant[] {
  return Object.values(room.participants).filter((p) => !p.isSpectator);
}

export function votedCount(room: Pick<RoomState, "participants">): number {
  return players(room).filter((p) => p.vote !== null).length;
}

function withParticipant(room: RoomState, participant: Participant): RoomState {
  return { ...room, participants: { ...room.participants, [participant.id]: participant } };
}

function startRound(room: RoomState, deck: RoomState["deck"]): RoomState {
  const participants = Object.fromEntries(
    Object.entries(room.participants).map(([id, p]) => [id, { ...p, vote: null }]),
  );
  return { participants, phase: "voting", deck };
}

function autoReveal(room: RoomState): RoomState {
  if (room.phase === "revealed") return room;
  const playerCount = players(room).length;
  const allVoted = playerCount > 0 && votedCount(room) === playerCount;
  return allVoted ? { ...room, phase: "revealed" } : room;
}

export function applyMessage(
  room: RoomState,
  participantId: string,
  message: ClientMessage,
): RoomState {
  const self = room.participants[participantId];

  switch (message.type) {
    case "join": {
      const name = cleanName(message.name);
      if (name === null) return room;
      return withParticipant(room, {
        id: participantId,
        name,
        isSpectator: message.isSpectator,
        vote: null,
      });
    }
    case "rename": {
      const name = cleanName(message.name);
      if (!self || name === null || name === self.name) return room;
      return withParticipant(room, { ...self, name });
    }
    case "setSpectator": {
      if (!self || self.isSpectator === message.isSpectator) return room;
      return autoReveal(
        withParticipant(room, {
          ...self,
          isSpectator: message.isSpectator,
          vote: message.isSpectator ? null : self.vote,
        }),
      );
    }
    case "vote": {
      const canVote = self !== undefined && !self.isSpectator && room.phase === "voting";
      if (!canVote || !isCard(room.deck, message.value)) return room;
      return autoReveal(withParticipant(room, { ...self, vote: message.value }));
    }
    case "reveal": {
      return room.phase === "revealed" ? room : { ...room, phase: "revealed" };
    }
    case "newRound": {
      return startRound(room, room.deck);
    }
    case "changeDeck": {
      return startRound(room, message.deck);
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
