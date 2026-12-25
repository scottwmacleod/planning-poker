import { describe, expect, it } from "vitest";

import { applyMessage, createRoom } from "./room";
import type { ClientMessage, RoomState } from "./types";

function play(...steps: [string, ClientMessage][]): RoomState {
  let state = createRoom();
  for (const [id, message] of steps) state = applyMessage(state, id, message);
  return state;
}

const join = (name: string, isObserver = false): ClientMessage => ({
  type: "join",
  name,
  isObserver,
});
const topic = (value: string): ClientMessage => ({ type: "setTopic", topic: value });

describe("setTopic", () => {
  it("names the round, trimmed and capped at 80 characters", () => {
    expect(play(["a", join("Alice")], ["a", topic("  Login page  ")]).topic).toBe("Login page");
    expect(play(["a", join("Alice")], ["a", topic("x".repeat(200))]).topic).toBe("x".repeat(80));
  });

  it("lets an observer name the round and anyone clear it", () => {
    const named = play(["a", join("Alice", true)], ["a", topic("Login page")]);
    expect(named.topic).toBe("Login page");
    expect(applyMessage(named, "a", topic("   ")).topic).toBe("");
  });

  it("ignores someone who hasn't joined, and a name that hasn't changed", () => {
    const room = play(["a", join("Alice")], ["a", topic("Login page")]);
    expect(applyMessage(room, "z", topic("Other"))).toBe(room);
    expect(applyMessage(room, "a", topic(" Login page "))).toBe(room);
  });

  it("keeps the name through a reveal, a new round and a deck change", () => {
    const room = play(
      ["a", join("Alice")],
      ["a", topic("Login page")],
      ["a", { type: "reveal" }],
      ["a", { type: "newRound" }],
      ["a", { type: "changeDeck", deck: "tshirt" }],
    );
    expect(room.topic).toBe("Login page");
  });
});
