import { nanoid } from "nanoid";
import { PartySocket } from "partysocket";

import { PING, ROOM_FULL_CODE } from "../lib/types";
import type { ClientMessage, RoomState, ServerMessage } from "../lib/types";
import { shouldCheck, startConnectionCheck } from "./connectionCheck";
import { OpeningLimit } from "./openingLimit";
import { roomServerHost } from "./roomServer";

const REFUSALS_BEFORE_SAYING_SO = 4;

interface RoomSocketEvents {
  onOpen: (socketId: string) => ClientMessage[];
  onStateBeforeJoin: (room: RoomState) => void;
  onState: (room: RoomState) => void;
  onAnswer: () => void;
  onSilent: () => void;
  onLost: () => void;
  onFull: () => void;
  onRefused: () => void;
}

function parseFrame(raw: string): unknown {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed;
  } catch {
    return null;
  }
}

function isStateMessage(data: unknown): data is ServerMessage {
  return typeof data === "object" && data !== null && "type" in data && data.type === "state";
}

export class RoomSocket {
  private readonly room: string;
  private readonly events: RoomSocketEvents;
  private readonly key = nanoid();
  private readonly openingLimit = new OpeningLimit();
  private readonly check = startConnectionCheck({
    ping: () => {
      this.socket.send(PING);
    },
    onAnswer: () => {
      this.events.onAnswer();
    },
    onSilent: () => {
      this.events.onSilent();
      this.openSpare();
    },
    onShown: (wasAway) => {
      if (wasAway) this.back();
      else this.restartSpare();
    },
  });
  private socket: PartySocket;
  private spare: PartySocket | undefined;
  private isFull = false;
  private refusals = 0;

  public constructor(room: string, id: string | undefined, events: RoomSocketEvents) {
    this.room = room;
    this.events = events;
    this.socket = this.open(id);
  }

  public send(message: ClientMessage): void {
    this.socket.send(JSON.stringify(message));
    this.check.checkNow();
  }

  public replace(): void {
    this.refusals = 0;
    this.dropSpare();
    this.swapTo(this.open(this.socket.id));
  }

  public backOnline(): void {
    if (this.isFull) return;
    if (this.socket.readyState !== WebSocket.OPEN) {
      this.replace();
      return;
    }
    this.restartSpare();
    if (!this.check.checkNow()) this.events.onAnswer();
  }

  public close(): void {
    this.check.stop();
    this.dropSpare();
    this.socket.close();
  }

  private open(id?: string): PartySocket {
    const host = roomServerHost({
      NEXT_PUBLIC_ROOM_SERVER_HOST: import.meta.env.NEXT_PUBLIC_ROOM_SERVER_HOST,
      NEXT_PUBLIC_PARTYKIT_HOST: import.meta.env.NEXT_PUBLIC_PARTYKIT_HOST,
    });
    const connectionTimeout = this.openingLimit.next();
    const startedAt = performance.now();
    const socket = new PartySocket({
      host,
      room: this.room,
      id,
      query: { key: this.key },
      minReconnectionDelay: 300,
      maxReconnectionDelay: 2000,
      connectionTimeout,
    });

    function gaveUpOpening(): boolean {
      const elapsed = performance.now() - startedAt;
      return socket.readyState === WebSocket.CLOSING && elapsed >= connectionTimeout;
    }

    socket.addEventListener("open", () => {
      this.refusals = 0;
      const isFirstTry = socket.retryCount === 0;
      this.openingLimit.opened(isFirstTry ? performance.now() - startedAt : null);
      if (socket === this.spare) this.swapTo(socket);
      for (const message of this.events.onOpen(socket.id)) socket.send(JSON.stringify(message));
      this.check.opened();
    });

    socket.addEventListener("close", (e: CloseEvent) => {
      if (e.code === ROOM_FULL_CODE) {
        socket.close();
        this.isFull = true;
        this.events.onFull();
      }
      if (gaveUpOpening()) {
        this.openingLimit.timedOut();
        if (socket === this.spare) this.restartSpare();
        else if (socket === this.socket) this.replace();
        return;
      }
      if (socket !== this.socket) return;
      this.countRefusal();
      if (this.spare) this.swapTo(this.spare);
      else this.lost();
    });

    socket.addEventListener("message", (e: MessageEvent<string>) => {
      this.dropSpare();
      this.check.heard(e.data);
      const data = parseFrame(e.data);
      if (!isStateMessage(data)) return;
      if (Object.hasOwn(data.participants, socket.id)) this.events.onState(data);
      else this.events.onStateBeforeJoin(data);
    });

    return socket;
  }

  private swapTo(next: PartySocket): void {
    const old = this.socket;
    this.socket = next;
    this.spare = undefined;
    old.close();
    this.lost();
  }

  private countRefusal(): void {
    this.refusals = shouldCheck() ? this.refusals + 1 : 0;
    if (this.refusals >= REFUSALS_BEFORE_SAYING_SO) this.events.onRefused();
  }

  private lost(): void {
    this.check.closed();
    this.events.onLost();
  }

  private back(): void {
    if (this.isFull) return;
    if (this.socket.readyState === WebSocket.OPEN) {
      this.dropSpare();
      this.openSpare();
    } else this.replace();
  }

  private openSpare(): void {
    this.spare ??= this.open(this.socket.id);
  }

  private restartSpare(): void {
    if (!this.spare || this.isFull) return;
    this.dropSpare();
    this.openSpare();
  }

  private dropSpare(): void {
    this.spare?.close();
    this.spare = undefined;
  }
}
