import type { RoomState } from "../lib/types";

export function readObserving(value: Record<string, unknown>): boolean | undefined {
  const observing = value.isObserver ?? value.isSpectator;
  return typeof observing === "boolean" ? observing : undefined;
}

export function withBothWords(room: RoomState): RoomState {
  const participants = Object.fromEntries(
    Object.entries(room.participants).map(([id, p]) => [id, { ...p, isSpectator: p.isObserver }]),
  );
  return { ...room, participants };
}
