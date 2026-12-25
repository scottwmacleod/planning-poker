import type { ClientMessage, RoomState } from "../lib/types";

export interface KeptVote {
  value: string | null;
  round: number;
}

export function keptVote(kept: KeptVote | null, message: ClientMessage): KeptVote | null {
  if (message.type === "vote" || message.type === "unvote") {
    const { round } = message;
    if (round === undefined) return null;
    return { value: message.type === "vote" ? message.value : null, round };
  }
  return message.type === "setObserver" && kept !== null ? { ...kept, value: null } : kept;
}

export function voteToSendAgain(
  kept: KeptVote | null,
  room: RoomState,
  selfId: string,
): ClientMessage | null {
  if (kept === null || room.round !== kept.round || room.phase === "revealed") return null;
  const self = room.participants[selfId];
  if (self === undefined || self.isObserver || self.vote === kept.value) return null;
  const { value, round } = kept;
  return value === null ? { type: "unvote", round } : { type: "vote", value, round };
}
