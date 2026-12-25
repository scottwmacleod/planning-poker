import { applyMessage, createRoom, viewFor } from "../../lib/room";
import type { ClientMessage, RoomState } from "../../lib/types";
import { isShownAtOnce, NOTHING_YET, ownTapsReducer } from "../../src/ownTaps";
import type { OwnTapsState } from "../../src/ownTaps";

export const ME = "me";

export function vote(value: string): ClientMessage {
  return { type: "vote", value };
}

export const UNVOTE: ClientMessage = { type: "unvote" };
export const REVEAL: ClientMessage = { type: "reveal" };
export const NEW_ROUND: ClientMessage = { type: "newRound" };
export const UNDO: ClientMessage = { type: "restoreRound" };
export const T_SHIRT: ClientMessage = { type: "changeDeck", deck: "tshirt" };
export const FIBONACCI: ClientMessage = { type: "changeDeck", deck: "fibonacci" };
export const OBSERVE: ClientMessage = { type: "setObserver", isObserver: true };
export const PLAY: ClientMessage = { type: "setObserver", isObserver: false };
const FOR_ANY_ROUND = new Set<ClientMessage["type"]>(["rename", "setObserver", "setTopic"]);

export function roomWith(...ids: string[]): RoomState {
  let room = createRoom();
  for (const id of ids) {
    room = applyMessage(room, id, { type: "join", name: id, isObserver: false });
  }
  return room;
}

export function after(room: RoomState, ...steps: [string, ClientMessage][]): RoomState {
  let next = room;
  for (const [id, message] of steps) next = applyMessage(next, id, message);
  return next;
}

export function flippedRoom(): RoomState {
  return after(roomWith(ME, "bob"), [ME, vote("5")], ["bob", vote("3")], ["bob", REVEAL]);
}

export class Line {
  public server: RoomState;
  public view: OwnTapsState;
  private readonly toServer: ClientMessage[] = [];
  private readonly toMe: RoomState[] = [];

  public constructor(server: RoomState) {
    this.server = server;
    this.view = ownTapsReducer(NOTHING_YET, { type: "received", room: viewFor(server, ME) });
  }

  public tap(tapped: ClientMessage): void {
    const { round } = this.screen;
    const message = FOR_ANY_ROUND.has(tapped.type) ? tapped : { ...tapped, round };
    this.toServer.push(message);
    if (isShownAtOnce(message)) {
      this.view = ownTapsReducer(this.view, { type: "sent", selfId: ME, tap: message });
    }
  }

  public change(next: RoomState): void {
    if (next === this.server) return;
    this.server = next;
    this.toMe.push(viewFor(next, ME));
  }

  public serverReads(): void {
    const message = this.toServer.shift();
    if (message) this.change(applyMessage(this.server, ME, message));
  }

  public browserReads(): void {
    const room = this.toMe.shift();
    if (room) this.view = ownTapsReducer(this.view, { type: "received", room });
  }

  public settle(): void {
    while (this.toServer.length > 0) this.serverReads();
    while (this.toMe.length > 0) this.browserReads();
  }

  public teammate(message: ClientMessage): void {
    this.change(applyMessage(this.server, "bob", message));
  }

  public get screen(): RoomState {
    if (this.view.shown === null) throw new Error("No room to show");
    return this.view.shown;
  }

  public get card(): string | null | undefined {
    return this.view.shown?.participants[ME]?.vote;
  }
}
