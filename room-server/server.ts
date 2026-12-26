import { routePartykitRequest, Server } from "partyserver";
import type { Connection } from "partyserver";

import { isDeck } from "../lib/cards";
import { applyMessage, createRoom, leave, viewFor } from "../lib/room";
import {
  AUTO_REVEAL_DELAY_MS,
  MAX_CONNECTIONS_PER_ROOM,
  MAX_MESSAGE_LENGTH,
  MAX_MESSAGES_PER_SECOND,
  PING,
  PONG,
  ROOM_FULL_CODE,
} from "../lib/types";
import type { ClientMessage, RoomState, ServerMessage } from "../lib/types";
import { hasJoined, putBack, readSaved, restoreRoom, saveFor } from "./savedRoom";
import type { SavedConnection } from "./savedRoom";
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

function setObserverMessage(msg: Record<string, unknown>): ClientMessage | null {
  const { isObserver } = msg;
  return typeof isObserver === "boolean" ? { type: "setObserver", isObserver } : null;
}

const BARE_MESSAGE_TYPES = ["unvote", "reveal", "newRound", "restoreRound"] as const;

function isBareMessageType(type: unknown): type is (typeof BARE_MESSAGE_TYPES)[number] {
  return BARE_MESSAGE_TYPES.some((bare) => bare === type);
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

  const round = typeof msg.round === "number" ? { round: msg.round } : {};
  if (isBareMessageType(msg.type)) return { type: msg.type, ...round };
  switch (msg.type) {
    case "join": {
      if (typeof msg.name !== "string" || typeof msg.isObserver !== "boolean") return null;
      return { type: "join", name: msg.name, isObserver: msg.isObserver };
    }
    case "rename": {
      if (typeof msg.name !== "string") return null;
      return { type: "rename", name: msg.name };
    }
    case "vote": {
      return typeof msg.value === "string" ? { type: "vote", value: msg.value, ...round } : null;
    }
    case "setObserver": {
      return setObserverMessage(msg);
    }
    case "changeDeck": {
      return isDeck(msg.deck) ? { type: "changeDeck", deck: msg.deck, ...round } : null;
    }
    case "setTopic": {
      return typeof msg.topic === "string" ? { type: "setTopic", topic: msg.topic } : null;
    }
    default: {
      return null;
    }
  }
}

const NORMAL_CLOSURE = 1000;
const POLICY_VIOLATION = 1008;
const SERVER_ERROR = 1011;

function keyOf({ uri }: Connection): string | null {
  return uri === null ? null : new URL(uri).searchParams.get("key");
}

function closeReplaced(old: Connection): void {
  old.setState(null);
  old.close(NORMAL_CLOSURE, "Reconnected");
}

interface FlippedCard {
  vote: string;
  key: string;
}

interface MessageWindow {
  startedAt: number;
  count: number;
}

export class PokerRoom extends Server {
  public static options = { hibernate: true };
  private readonly blank = { ...createRoom(), round: Date.now() };
  state: RoomState = this.blank;
  private countdown: ReturnType<typeof setTimeout> | null = null;
  private readonly windows = new Map<string, MessageWindow>();
  private readonly flippedCards = new Map<string, FlippedCard>();

  public onStart(): void {
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    this.report("onStart", () => {
      const connections: SavedConnection[] = [];
      for (const conn of this.getConnections()) {
        const saved = readSaved(conn.state);
        if (saved) connections.push({ id: conn.id, saved });
        else conn.close(SERVER_ERROR, "Room state lost");
      }
      this.state = restoreRoom(connections) ?? this.blank;
      if (this.state.phase === "countdown") this.startCountdown();
    });
  }

  onConnect(conn: Connection) {
    const ok = this.report("onConnect", () => {
      for (const other of this.othersLike(conn)) {
        if (!hasJoined(other.state)) closeReplaced(other);
      }
      if (this.peopleConnected() > MAX_CONNECTIONS_PER_ROOM) {
        console.info({ message: "room full", limit: MAX_CONNECTIONS_PER_ROOM });
        conn.close(ROOM_FULL_CODE, "Room is full");
        return;
      }
      conn.setState({ ...saveFor(this.state, conn.id), joined: false });
      conn.send(PONG);
      this.sendRoom(conn);
    });
    if (!ok) conn.close(SERVER_ERROR, "Server error");
  }

  private othersLike(conn: Connection): Connection[] {
    return [...this.getConnections()].filter((other) => other !== conn && other.id === conn.id);
  }

  private peopleConnected(): number {
    return new Set(Array.from(this.getConnections(), ({ id }) => id)).size;
  }

  onClose(conn: Connection) {
    this.windows.delete(conn.id);
    this.report("onClose", () => this.removeParticipant(conn));
  }

  private removeParticipant(conn: Connection): void {
    if (this.othersLike(conn).length > 0) return;
    const room = this.roomWith(conn);
    this.update(leave(room, conn.id));
    this.keepFlippedCard(room, conn);
  }

  private keepFlippedCard({ phase, participants }: RoomState, conn: Connection): void {
    const vote = participants[conn.id]?.vote ?? null;
    const key = keyOf(conn);
    if (phase !== "revealed" || vote === null || key === null) return;
    this.flippedCards.set(conn.id, { vote, key });
  }

  private withFlippedCard(room: RoomState, conn: Connection): RoomState {
    const card = this.flippedCards.get(conn.id);
    const self = room.participants[conn.id];
    if (card === undefined || self === undefined || card.key !== keyOf(conn)) return room;
    this.flippedCards.delete(conn.id);
    if (self.isObserver) return room;
    const participants = { ...room.participants, [conn.id]: { ...self, vote: card.vote } };
    return { ...room, participants };
  }

  private roomWith(conn: Connection): RoomState {
    if (Object.hasOwn(this.state.participants, conn.id)) return this.state;
    const saved = readSaved(conn.state);
    if (!saved) return this.state;
    const connection = { id: conn.id, saved };
    const room = this.state === this.blank ? restoreRoom([connection]) : null;
    return room ?? putBack(this.state, connection);
  }

  onMessage(sender: Connection, message: string) {
    if (sender.readyState !== WebSocket.OPEN) return;
    this.report("onMessage", () => {
      if (!this.withinRate(sender)) return;
      if (message.length > MAX_MESSAGE_LENGTH) return;
      const data = parseClientMessage(message);
      if (!data) return;
      if (data.type === "join") {
        for (const other of this.othersLike(sender)) closeReplaced(other);
        this.saveTo(sender, true);
      }
      if (!hasJoined(sender.state)) return;
      const next = applyMessage(this.state, sender.id, data);
      this.update(data.type === "join" ? this.withFlippedCard(next, sender) : next);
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
    if (next.round !== this.state.round) this.flippedCards.clear();
    this.state = next;
    this.save();
    for (const conn of this.getConnections()) this.sendRoom(conn);
    if (countdownStarted) this.startCountdown();
    if (next.phase !== "countdown") this.stopCountdown();
  }

  private save() {
    for (const conn of this.getConnections()) this.saveTo(conn, hasJoined(conn.state));
  }

  private saveTo(conn: Connection, joined: boolean): void {
    const ok = this.report("save", () => {
      conn.setState({ ...saveFor(this.state, conn.id), joined });
    });
    if (!ok) conn.close(SERVER_ERROR, "Server error");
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

  private sendRoom(conn: Connection): void {
    const isWaitingToTakeOver =
      !hasJoined(conn.state) && Object.hasOwn(this.state.participants, conn.id);
    if (isWaitingToTakeOver) return;
    const msg: ServerMessage = { type: "state", ...viewFor(this.state, conn.id) };
    conn.send(JSON.stringify(msg));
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
