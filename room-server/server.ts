import { type Connection, routePartykitRequest, Server } from "partyserver";

import { isDeck } from "../lib/cards";
import { applyMessage, createRoom, leave, viewFor } from "../lib/room";
import {
  AUTO_REVEAL_DELAY_MS,
  type ClientMessage,
  MAX_CONNECTIONS_PER_ROOM,
  MAX_MESSAGE_LENGTH,
  MAX_MESSAGES_PER_SECOND,
  ROOM_FULL_CODE,
  type RoomState,
  type ServerMessage,
} from "../lib/types";
import { reportError } from "./telemetry";

const ALLOWED_ORIGINS = [
  /^https:\/\/planning-poker-eta-neon\.vercel\.app$/,
  /^https:\/\/planning-poker\.scottmacleod\.co$/,
  /^https:\/\/planning-poker-[a-z0-9-]+-scottwmacleods-projects\.vercel\.app$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];

function isAllowedOrigin(origin: string | null): boolean {
  return origin !== null && ALLOWED_ORIGINS.some((re) => re.test(origin));
}

function parseClientMessage(raw: string): ClientMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const msg = data as Record<string, unknown>;

  switch (msg.type) {
    case "join": {
      if (typeof msg.name !== "string" || typeof msg.isSpectator !== "boolean") return null;
      return { type: "join", name: msg.name, isSpectator: msg.isSpectator };
    }
    case "rename": {
      if (typeof msg.name !== "string") return null;
      return { type: "rename", name: msg.name };
    }
    case "vote":
      return typeof msg.value === "string" ? { type: "vote", value: msg.value } : null;
    case "setSpectator":
      return typeof msg.isSpectator === "boolean"
        ? { type: "setSpectator", isSpectator: msg.isSpectator }
        : null;
    case "changeDeck":
      return isDeck(msg.deck) ? { type: "changeDeck", deck: msg.deck } : null;
    case "unvote":
    case "reveal":
    case "newRound":
    case "restoreRound":
      return { type: msg.type };
    default:
      return null;
  }
}

const POLICY_VIOLATION = 1008;

interface MessageWindow {
  startedAt: number;
  count: number;
}

export class PokerRoom extends Server {
  state: RoomState = createRoom();
  private countdown: ReturnType<typeof setTimeout> | null = null;
  private readonly windows = new Map<string, MessageWindow>();

  onConnect(conn: Connection) {
    const ok = this.report("onConnect", () => {
      if ([...this.getConnections()].length > MAX_CONNECTIONS_PER_ROOM) {
        console.info({ message: "room full", limit: MAX_CONNECTIONS_PER_ROOM });
        conn.close(ROOM_FULL_CODE, "Room is full");
        return;
      }
      conn.send(this.stateMessage(conn.id));
    });
    if (!ok) conn.close(1011, "Server error");
  }

  onClose(conn: Connection) {
    this.windows.delete(conn.id);
    this.report("onClose", () => this.update(leave(this.state, conn.id)));
  }

  onMessage(sender: Connection, message: string) {
    this.report("onMessage", () => {
      if (!this.withinRate(sender)) return;
      if (message.length > MAX_MESSAGE_LENGTH) return;
      const data = parseClientMessage(message);
      if (data) this.update(applyMessage(this.state, sender.id, data));
    });
  }

  private withinRate(sender: Connection): boolean {
    const now = Date.now();
    const current = this.windows.get(sender.id);
    const window =
      current === undefined || now - current.startedAt >= 1000
        ? { startedAt: now, count: 0 }
        : current;
    window.count += 1;
    this.windows.set(sender.id, window);
    if (window.count <= MAX_MESSAGES_PER_SECOND) return true;
    if (window.count === MAX_MESSAGES_PER_SECOND + 1) {
      sender.close(POLICY_VIOLATION, "Too many messages");
    }
    return false;
  }

  private report(handler: string, run: () => void): boolean {
    try {
      run();
      return true;
    } catch (error) {
      reportError(error, `PokerRoom.${handler}`, (p) => this.ctx.waitUntil(p));
      return false;
    }
  }

  private update(next: RoomState) {
    if (next === this.state) return;
    const countdownStarted = next.phase === "countdown" && this.state.phase !== "countdown";
    this.state = next;
    for (const conn of this.getConnections()) conn.send(this.stateMessage(conn.id));
    if (countdownStarted) this.startCountdown();
    if (next.phase !== "countdown") this.stopCountdown();
  }

  private startCountdown() {
    this.stopCountdown();
    this.countdown = setTimeout(() => {
      this.countdown = null;
      this.report("countdown", () => {
        if (this.state.phase === "countdown") this.update({ ...this.state, phase: "revealed" });
      });
    }, AUTO_REVEAL_DELAY_MS);
  }

  private stopCountdown() {
    if (this.countdown === null) return;
    clearTimeout(this.countdown);
    this.countdown = null;
  }

  private stateMessage(viewerId: string) {
    const msg: ServerMessage = { type: "state", ...viewFor(this.state, viewerId) };
    return JSON.stringify(msg);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const origin = request.headers.get("Origin");
    if (!isAllowedOrigin(origin)) {
      const isUnknownBrowserOrigin = origin !== null;
      if (isUnknownBrowserOrigin) {
        console.warn({ message: "origin refused", origin: origin.slice(0, 200) });
      }
      return new Response("Forbidden", { status: 403 });
    }
    try {
      return (
        (await routePartykitRequest(request, env)) ?? new Response("Not found", { status: 404 })
      );
    } catch (error) {
      reportError(error, "fetch", (p) => ctx.waitUntil(p));
      return new Response("Server error", { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
