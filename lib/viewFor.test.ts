import { describe, expect, it } from "vitest";

import { applyMessage, createRoom, viewFor, votedCount } from "./room";
import { HIDDEN_VOTE } from "./types";
import type { RoomState } from "./types";

function aliceVotedFive(): RoomState {
  let room = createRoom();
  room = applyMessage(room, "a", { type: "join", name: "Alice", isSpectator: false });
  room = applyMessage(room, "b", { type: "join", name: "Bob", isSpectator: false });
  return applyMessage(room, "a", { type: "vote", value: "5" });
}

describe("what each person sees", () => {
  it("hides other people's votes while voting", () => {
    const view = viewFor(aliceVotedFive(), "b");
    expect(view.participants.a!.vote).toBe(HIDDEN_VOTE);
    expect(view.participants.b!.vote).toBeNull();
  });

  it("shows you your own vote", () => {
    expect(viewFor(aliceVotedFive(), "a").participants.a!.vote).toBe("5");
  });

  it("hides other people's votes during the countdown", () => {
    const room = applyMessage(aliceVotedFive(), "b", { type: "vote", value: "8" });
    expect(room.phase).toBe("countdown");
    expect(viewFor(room, "b").participants.a!.vote).toBe(HIDDEN_VOTE);
  });

  it("shows every vote once revealed", () => {
    const room = applyMessage(aliceVotedFive(), "b", { type: "reveal" });
    expect(viewFor(room, "b")).toStrictEqual(room);
  });

  it("still counts hidden votes as votes", () => {
    expect(votedCount(viewFor(aliceVotedFive(), "b"))).toBe(1);
  });
});
