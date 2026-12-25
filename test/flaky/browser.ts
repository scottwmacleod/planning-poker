import { vi } from "vitest";

import { BrowserSocket } from "./browserSocket";
import { CLOSING, OPEN } from "./line";
import { FlakyNetwork } from "./network";
import type { RoomServer } from "./network";

export function flakyNetwork(startRoom: () => RoomServer): FlakyNetwork {
  const net = new FlakyNetwork(startRoom);
  const dial = vi.fn<(url: string) => BrowserSocket>((url) => new BrowserSocket(url, net));
  vi.stubGlobal("WebSocket", Object.assign(dial, { CLOSING, OPEN }));
  return net;
}

export const AWAY_MS = 31_000;

export function show(visibility: DocumentVisibilityState): void {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(visibility);
  document.dispatchEvent(new Event("visibilitychange"));
}

export function leaveTab(): void {
  show("hidden");
}

export function comeBack(): void {
  show("visible");
}
