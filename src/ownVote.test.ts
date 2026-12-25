import { describe, expect, it } from "vitest";

import { applyMessage, createRoom, leave, viewFor } from "../lib/room";
import type { ClientMessage, RoomState } from "../lib/types";
import { NOTHING_YET, ownVoteReducer } from "./ownVote";
import type { OwnVoteState } from "./ownVote";

const ME = "me";

function vote(value: string): ClientMessage {
  return { type: "vote", value };
}

const UNVOTE: ClientMessage = { type: "unvote" };

function roomWith(...ids: string[]): RoomState {
  let room = createRoom();
  for (const id of ids) {
    room = applyMessage(room, id, { type: "join", name: id, isSpectator: false });
  }
  return room;
}

class Line {
  public server: RoomState;
  public view: OwnVoteState;
  private readonly toServer: ClientMessage[] = [];
  private readonly toMe: RoomState[] = [];

  public constructor(server: RoomState) {
    this.server = server;
    this.view = ownVoteReducer(NOTHING_YET, { type: "received", room: viewFor(server, ME) });
  }

  public tap(message: ClientMessage): void {
    this.toServer.push(message);
    if (message.type === "vote" || message.type === "unvote") {
      this.view = ownVoteReducer(this.view, { type: "sent", selfId: ME, message });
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
    if (room) this.view = ownVoteReducer(this.view, { type: "received", room });
  }

  public settle(): void {
    while (this.toServer.length > 0) this.serverReads();
    while (this.toMe.length > 0) this.browserReads();
  }

  public get card(): string | null | undefined {
    return this.view.shown?.participants[ME]?.vote;
  }
}

function numbers(seed: number): (below: number) => number {
  let value = seed;
  return (below) => {
    value = (value * 48_271) % 2_147_483_647;
    return value % below;
  };
}

const CARDS = ["1", "3", "5", "?"] as const;
const DECK_CHOICES = ["tshirt", "fibonacci"] as const;

const TEAMMATES: ((room: RoomState, pick: (below: number) => number) => RoomState)[] = [
  (room, pick) => applyMessage(room, "bob", vote(CARDS[pick(4)] ?? "1")),
  (room) => applyMessage(room, "cat", vote("8")),
  (room) => applyMessage(room, "bob", UNVOTE),
  (room) => applyMessage(room, "bob", { type: "reveal" }),
  (room) => applyMessage(room, "bob", { type: "newRound" }),
  (room) => applyMessage(room, "bob", { type: "restoreRound" }),
  (room, pick) =>
    applyMessage(room, "bob", { type: "changeDeck", deck: DECK_CHOICES[pick(2)] ?? "tshirt" }),
  (room) => leave(room, "cat"),
];

function playRandomly(line: Line, seed: number): void {
  const pick = numbers(seed);
  for (let step = 0; step < 60; step += 1) {
    const roll = pick(10);
    if (roll < 2) line.tap(vote(CARDS[pick(4)] ?? "1"));
    else if (roll === 2) line.tap(UNVOTE);
    else if (roll < 6) line.serverReads();
    else if (roll < 9) line.browserReads();
    else line.change(TEAMMATES[pick(TEAMMATES.length)]?.(line.server, pick) ?? line.server);
  }
  line.settle();
}

describe("your own vote before the server answers", () => {
  it("shows a tapped card, and taking it back, at once", () => {
    const line = new Line(roomWith(ME, "bob"));
    line.tap(vote("5"));
    expect(line.card).toBe("5");
    line.tap(UNVOTE);
    expect(line.card).toBeNull();
  });

  it("never steps back to an earlier card while later taps are on their way", () => {
    const line = new Line(applyMessage(roomWith(ME, "bob"), ME, vote("5")));
    line.tap(vote("3"));
    line.tap(vote("5"));
    line.change(applyMessage(line.server, "bob", { type: "rename", name: "Rob" }));
    line.browserReads();
    expect(line.card).toBe("5");
    line.serverReads();
    line.browserReads();
    expect(line.card).toBe("5");
    line.settle();
    expect(line.card).toBe("5");
    expect(line.view.waiting).toStrictEqual([]);
  });

  it("drops the card when the round was flipped before the vote arrived", () => {
    const line = new Line(roomWith(ME, "bob"));
    line.tap(vote("5"));
    line.change(applyMessage(line.server, "bob", { type: "reveal" }));
    line.browserReads();
    expect(line.card).toBeNull();
    line.serverReads();
    line.change(applyMessage(line.server, "bob", { type: "newRound" }));
    line.settle();
    expect(line.card).toBeNull();
  });

  it("drops a card the new deck doesn't have, and keeps one it does", () => {
    const line = new Line(roomWith(ME, "bob"));
    line.tap(vote("5"));
    line.tap(vote("?"));
    line.change(applyMessage(line.server, "bob", { type: "changeDeck", deck: "tshirt" }));
    line.browserReads();
    expect(line.view.waiting).toStrictEqual([vote("?")]);
    expect(line.card).toBe("?");
    line.settle();
    expect(line.card).toBe("?");
  });

  it("drops the card once you are observing", () => {
    const line = new Line(roomWith(ME, "bob"));
    line.tap({ type: "setSpectator", isSpectator: true });
    line.tap(vote("5"));
    line.settle();
    expect(line.card).toBeNull();
    expect(line.view.waiting).toStrictEqual([]);
  });

  it("goes back to what the server last said when it is told to forget", () => {
    const line = new Line(applyMessage(roomWith(ME, "bob"), ME, vote("3")));
    line.tap(vote("5"));
    line.view = ownVoteReducer(line.view, { type: "forget" });
    expect(line.card).toBe("3");
  });

  it("never flips the cards by itself", () => {
    const line = new Line(applyMessage(roomWith(ME, "bob"), "bob", vote("3")));
    line.tap(vote("5"));
    expect(line.view.shown?.phase).toBe("countdown");
    expect(line.view.shown?.participants.bob?.vote).toBe("hidden");
  });

  it("ends on the server's room whatever order things arrive in", () => {
    expect.hasAssertions();
    for (let seed = 1; seed <= 300; seed += 1) {
      const line = new Line(roomWith(ME, "bob", "cat"));
      playRandomly(line, seed);
      expect(line.view.waiting).toStrictEqual([]);
      expect(line.view.shown).toStrictEqual(viewFor(line.server, ME));
    }
  });
});
