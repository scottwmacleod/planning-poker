import type { RoomState } from "../../lib/types";
import { newLine } from "./line";
import type { Line } from "./line";
import type { FlakyNetwork } from "./network";

export interface Teammate {
  line: Line;
  seen: RoomState[];
}

function isRoom(data: unknown): data is RoomState {
  return typeof data === "object" && data !== null && "participants" in data;
}

export function teammateIn(net: FlakyNetwork): Teammate {
  const line = newLine("bob");
  const seen: RoomState[] = [];
  line.send = (raw) => {
    const data: unknown = raw === "pong" ? null : JSON.parse(raw);
    if (isRoom(data)) seen.push(data);
  };
  net.connect(line);
  net.teammateSays(line, { type: "join", name: "Bob", isObserver: false });
  return { line, seen };
}

export function votesIn(room: RoomState | null): (string | null)[] {
  return Object.values(room?.participants ?? {}).map(({ vote }) => vote);
}
