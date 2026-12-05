import { describe, expect, it } from "vitest";

import { applyMessage, createRoom, leave } from "./room";
import type { ClientMessage, RoomState } from "./types";

function play(...steps: [string, ClientMessage][]): RoomState {
  let state = createRoom();
  for (const [id, message] of steps) state = applyMessage(state, id, message);
  return state;
}

const join = (name: string): ClientMessage => ({ type: "join", name, isSpectator: false });
const vote = (value: string): ClientMessage => ({ type: "vote", value });

describe("restoreRound", () => {
  const restore: ClientMessage = { type: "restoreRound" };
  const revealedRound: [string, ClientMessage][] = [
    ["a", join("Alice")],
    ["b", join("Bob")],
    ["a", vote("5")],
    ["b", vote("8")],
    ["a", { type: "reveal" }],
  ];

  it("brings back the round a new round cleared, revealed", () => {
    const room = play(...revealedRound, ["a", { type: "newRound" }], ["b", restore]);
    expect(room.phase).toBe("revealed");
    expect(room.participants.a?.vote).toBe("5");
    expect(room.participants.b?.vote).toBe("8");
    expect(room.lastRound).toBeNull();
  });

  it("keeps the cleared votes only until someone votes in the new round", () => {
    const room = play(...revealedRound, ["a", { type: "newRound" }], ["b", vote("3")]);
    expect(room.lastRound).toBeNull();
    expect(applyMessage(room, "a", restore)).toBe(room);
  });

  it("still brings the round back when two people start a new round at once", () => {
    const room = play(
      ...revealedRound,
      ["a", { type: "newRound" }],
      ["b", { type: "newRound" }],
      ["b", restore],
    );
    expect(room.phase).toBe("revealed");
    expect(room.participants.a?.vote).toBe("5");
    expect(room.participants.b?.vote).toBe("8");
  });

  it("never reveals votes that were cast but not yet flipped", () => {
    const room = play(
      ["a", join("Alice")],
      ["b", join("Bob")],
      ["a", vote("5")],
      ["b", { type: "newRound" }],
    );
    expect(applyMessage(room, "b", restore).phase).toBe("voting");
    expect(room.participants.a?.vote).toBe("5");
  });

  it("does nothing when there's no round to bring back", () => {
    const room = play(["a", join("Alice")]);
    expect(applyMessage(room, "a", restore)).toBe(room);
  });

  it("leaves out someone who left, and keeps someone who joined since with no vote", () => {
    let room = play(...revealedRound, ["a", { type: "newRound" }]);
    room = leave(room, "b");
    room = applyMessage(room, "c", join("Cat"));
    room = applyMessage(room, "a", restore);
    expect(Object.keys(room.participants)).toStrictEqual(["a", "c"]);
    expect(room.participants.a?.vote).toBe("5");
    expect(room.participants.c?.vote).toBeNull();
  });

  it("forgets the cleared votes when the deck changes", () => {
    const room = play(
      ...revealedRound,
      ["a", { type: "newRound" }],
      ["a", { type: "changeDeck", deck: "tshirt" }],
    );
    expect(room.lastRound).toBeNull();
  });
});
