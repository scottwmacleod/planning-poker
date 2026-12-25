import { describe, expect, it } from "vitest";

import { applyMessage, viewFor } from "../lib/room";
import { playWithTeammates, screensChangedByAnswers } from "../test/flaky/randomTaps";
import {
  after,
  flippedRoom,
  Line,
  ME,
  NEW_ROUND,
  OBSERVE,
  PLAY,
  roomWith,
  T_SHIRT,
  UNDO,
  UNVOTE,
  vote,
} from "../test/flaky/tapLine";
import { ownTapsReducer } from "./ownTaps";

describe("your own taps before the server answers", () => {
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

  it("drops cards from the old round when a teammate changes the deck, even one both decks have", () => {
    const line = new Line(roomWith(ME, "bob"));
    line.tap(vote("5"));
    line.tap(vote("?"));
    line.teammate(T_SHIRT);
    line.browserReads();
    expect(line.view.waiting).toStrictEqual([]);
    expect(line.card).toBeNull();
    line.settle();
    expect(line.card).toBeNull();
  });

  it("drops the card once you are observing", () => {
    const line = new Line(roomWith(ME, "bob"));
    line.tap({ type: "setObserver", isObserver: true });
    line.tap(vote("5"));
    line.settle();
    expect(line.card).toBeNull();
    expect(line.view.waiting).toStrictEqual([]);
  });

  it("goes back to what the server last said when it is told to forget", () => {
    const line = new Line(applyMessage(roomWith(ME, "bob"), ME, vote("3")));
    line.tap(vote("5"));
    line.view = ownTapsReducer(line.view, { type: "forget" });
    expect(line.card).toBe("3");
  });

  it("never flips the cards by itself", () => {
    const line = new Line(applyMessage(roomWith(ME, "bob"), "bob", vote("3")));
    line.tap(vote("5"));
    expect(line.view.shown?.phase).toBe("countdown");
    expect(line.view.shown?.participants.bob?.vote).toBe("hidden");
  });

  it("ends on the server's room, and never shows a hidden vote, whatever order things arrive in", () => {
    expect.hasAssertions();
    for (let seed = 1; seed <= 1000; seed += 1) {
      const line = new Line(roomWith(ME, "bob", "cat"));
      expect(playWithTeammates(line, seed)).toStrictEqual([]);
      expect(line.view.waiting).toStrictEqual([]);
      expect(line.view.shown).toStrictEqual(viewFor(line.server, ME));
    }
  });

  it("never changes your screen again when only you are tapping", () => {
    expect.hasAssertions();
    for (let seed = 1; seed <= 500; seed += 1) {
      expect(screensChangedByAnswers(seed)).toStrictEqual([]);
    }
  });

  it("skips no round and never goes back when a teammate presses New round too", () => {
    const line = new Line(flippedRoom());
    const { round } = line.server;
    line.tap(NEW_ROUND);
    line.tap(vote("8"));
    line.teammate(NEW_ROUND);
    line.teammate(vote("3"));
    expect(line.screen).toMatchObject({ round: round + 1, phase: "voting" });
    line.browserReads();
    expect(line.screen).toMatchObject({ round: round + 1, phase: "voting" });
    expect(line.view.waiting).toHaveLength(1);
    expect(line.card).toBe("8");
    line.settle();
    expect(line.server.round).toBe(round + 1);
    expect(line.server.participants).toMatchObject({ me: { vote: "8" }, bob: { vote: "3" } });
    expect(line.screen).toStrictEqual(viewFor(line.server, ME));
  });

  it("keeps a teammate's vote out of your next round while it crosses your deck change", () => {
    const line = new Line(roomWith(ME, "bob"));
    line.tap(T_SHIRT);
    line.teammate(vote("3"));
    line.browserReads();
    expect(line.screen.participants.bob?.vote).toBeNull();
    line.serverReads();
    line.teammate(vote("M"));
    line.browserReads();
    expect(line.screen.participants.bob?.vote).toBeNull();
    line.settle();
    expect(line.screen).toMatchObject({
      deck: "tshirt",
      participants: { bob: { vote: "hidden" } },
    });
  });

  it("gives up your deck change when a teammate started the next round first", () => {
    const line = new Line(flippedRoom());
    line.tap(T_SHIRT);
    line.teammate(NEW_ROUND);
    line.browserReads();
    expect(line.screen.deck).toBe("fibonacci");
    expect(line.view.waiting).toStrictEqual([]);
    line.settle();
    expect(line.server.deck).toBe("fibonacci");
  });

  it("brings the last round back as it was flipped, straight after your own new round", () => {
    const line = new Line(flippedRoom());
    const flipped = line.screen;
    line.tap(NEW_ROUND);
    expect(line.screen.lastRound).toStrictEqual({ me: "5", bob: "3" });
    line.tap(UNDO);
    expect(line.screen.participants).toStrictEqual(flipped.participants);
    expect(line.screen.phase).toBe("revealed");
    line.settle();
    expect(line.screen).toStrictEqual(viewFor(line.server, ME));
    expect(line.server.phase).toBe("revealed");
  });

  it("goes back to the new round when a teammate voted before your undo arrived", () => {
    const line = new Line(after(flippedRoom(), ["bob", NEW_ROUND]));
    line.tap(UNDO);
    line.teammate(vote("8"));
    line.browserReads();
    expect(line.screen).toMatchObject({ phase: "voting", lastRound: null });
    expect(line.screen.participants).toMatchObject({ me: { vote: null }, bob: { vote: "hidden" } });
    expect(line.view.waiting).toStrictEqual([]);
  });

  it("leaves starting and stopping the countdown to the server when you change role", () => {
    const line = new Line(after(roomWith(ME, "bob"), ["bob", vote("3")]));
    line.tap(OBSERVE);
    expect(line.screen).toMatchObject({
      phase: "voting",
      participants: { me: { isObserver: true } },
    });
    line.settle();
    expect(line.screen.phase).toBe("countdown");
    line.tap(PLAY);
    expect(line.screen).toMatchObject({
      phase: "countdown",
      participants: { me: { isObserver: false } },
    });
    line.settle();
    expect(line.screen.phase).toBe("voting");
  });

  it("keeps your role when you change it there and back while an older answer comes in", () => {
    const line = new Line(roomWith(ME, "bob"));
    line.tap(OBSERVE);
    line.tap(PLAY);
    line.tap(OBSERVE);
    line.teammate({ type: "setTopic", topic: "Login" });
    for (let count = 0; count < 4; count += 1) {
      line.browserReads();
      line.serverReads();
      expect(line.screen.participants[ME]?.isObserver).toBe(true);
    }
    line.settle();
    expect(line.view.waiting).toStrictEqual([]);
  });

  it("shows whichever round name the server heard last", () => {
    const line = new Line(roomWith(ME, "bob"));
    line.teammate({ type: "setTopic", topic: "Bob's" });
    line.tap({ type: "setTopic", topic: "Mine" });
    line.browserReads();
    expect(line.screen.topic).toBe("Mine");
    line.serverReads();
    line.teammate({ type: "setTopic", topic: "Bob's again" });
    line.settle();
    expect(line.screen.topic).toBe("Bob's again");
    expect(line.view.waiting).toStrictEqual([]);
  });
});
