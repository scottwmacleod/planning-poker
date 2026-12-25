import type { ClientMessage, RoomState } from "../lib/types";

export interface KeptVote {
  value: string;
  round: number;
}

export function keptVote(kept: KeptVote | null, message: ClientMessage): KeptVote | null {
  if (message.type === "vote") {
    const { value, round } = message;
    return round === undefined ? null : { value, round };
  }
  return message.type === "unvote" || message.type === "setObserver" ? null : kept;
}

export function voteToSendAgain(
  kept: KeptVote | null,
  room: RoomState,
  selfId: string,
): ClientMessage | null {
  if (kept === null || room.round !== kept.round) return null;
  const self = room.participants[selfId];
  const isMissing = self !== undefined && !self.isObserver && self.vote === null;
  return isMissing && room.phase !== "revealed" ? { type: "vote", ...kept } : null;
}
