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
const vote = (value: string): ClientMessage => ({ type: "vote", value });

describe("rejoining while still in the room", () => {
  const voted = play(["a", join("Alice")], ["b", join("Bob")], ["a", vote("5")]);

  it("keeps your vote", () => {
    const room = applyMessage(voted, "a", join("Alicia"));
    expect(room.participants.a).toStrictEqual({
      id: "a",
      name: "Alicia",
      isObserver: false,
      vote: "5",
    });
  });

  it("drops your vote if you come back as an observer", () => {
    expect(applyMessage(voted, "a", join("Alice", true)).participants.a?.vote).toBeNull();
  });

  it.each<[string, ClientMessage[]]>([
    ["a new round started", [{ type: "reveal" }, { type: "newRound" }]],
    ["the deck changed", [{ type: "changeDeck", deck: "tshirt" }]],
  ])("comes back without a vote if %s while you were away", (_label, messages) => {
    const room = play(
      ["a", join("Alice")],
      ["b", join("Bob")],
      ["a", vote("5")],
      ...messages.map((message): [string, ClientMessage] => ["b", message]),
      ["a", join("Alice")],
    );
    expect(room.participants.a?.vote).toBeNull();
  });
});
