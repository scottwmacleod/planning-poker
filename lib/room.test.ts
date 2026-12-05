import { describe, expect, it } from "vitest";

import { applyMessage, createRoom, leave, players, votedCount } from "./room";
import type { ClientMessage, RoomState } from "./types";

function play(...steps: [string, ClientMessage][]): RoomState {
  let state = createRoom();
  for (const [id, message] of steps) state = applyMessage(state, id, message);
  return state;
}

const join = (name: string, isSpectator = false): ClientMessage => ({
  type: "join",
  name,
  isSpectator,
});
const vote = (value: string): ClientMessage => ({ type: "vote", value });

describe("a new room", () => {
  it("starts voting on the fibonacci deck with nobody in it", () => {
    expect(createRoom()).toStrictEqual({
      participants: {},
      phase: "voting",
      deck: "fibonacci",
      lastRound: null,
    });
  });
});

describe("join", () => {
  it("adds a participant with no vote", () => {
    const room = play(["a", join("Alice")]);
    expect(room.participants.a).toStrictEqual({
      id: "a",
      name: "Alice",
      isSpectator: false,
      vote: null,
    });
  });

  it("trims the name, caps it at 24 characters and ignores a blank one", () => {
    expect(play(["a", join(`  ${"A".repeat(30)}  `)]).participants.a?.name).toBe("A".repeat(24));
    const room = createRoom();
    expect(applyMessage(room, "a", join("   "))).toBe(room);
  });

  it("keeps the deck when someone joins an emptied room", () => {
    const emptied = leave(
      play(["a", join("Alice")], ["a", { type: "changeDeck", deck: "tshirt" }]),
      "a",
    );
    expect(applyMessage(emptied, "b", join("Bob")).deck).toBe("tshirt");
  });
});

describe("vote", () => {
  it("records a player's vote", () => {
    expect(
      play(["a", join("Alice")], ["b", join("Bob")], ["a", vote("5")]).participants.a?.vote,
    ).toBe("5");
  });

  it("ignores an observer's vote", () => {
    const room = play(["a", join("Alice", true)]);
    expect(applyMessage(room, "a", vote("5"))).toBe(room);
  });

  it("ignores a vote after the reveal", () => {
    const room = play(["a", join("Alice")], ["a", { type: "reveal" }]);
    expect(applyMessage(room, "a", vote("5"))).toBe(room);
  });

  it("accepts a 2 on the fibonacci deck", () => {
    const room = play(["a", join("Alice")]);
    expect(applyMessage(room, "a", vote("2")).participants.a?.vote).toBe("2");
  });

  it("ignores a card from another deck", () => {
    const room = play(["a", join("Alice")], ["a", { type: "changeDeck", deck: "tshirt" }]);
    expect(applyMessage(room, "a", vote("5"))).toBe(room);
    expect(applyMessage(room, "a", vote("XL")).participants.a?.vote).toBe("XL");
  });

  it('accepts "?"', () => {
    expect(
      play(["a", join("Alice")], ["b", join("Bob")], ["a", vote("?")]).participants.a?.vote,
    ).toBe("?");
  });

  it("ignores a vote from someone who never joined", () => {
    const room = createRoom();
    expect(applyMessage(room, "ghost", vote("5"))).toBe(room);
  });
});

describe("auto-reveal", () => {
  it("starts the countdown once every player has voted", () => {
    const halfway = play(["a", join("Alice")], ["b", join("Bob")], ["a", vote("3")]);
    expect(halfway.phase).toBe("voting");
    expect(applyMessage(halfway, "b", vote("5")).phase).toBe("countdown");
  });

  it("does not wait for observers", () => {
    expect(play(["a", join("Alice")], ["o", join("Olive", true)], ["a", vote("3")]).phase).toBe(
      "countdown",
    );
  });

  it("starts the countdown when the last player still thinking becomes an observer", () => {
    const room = play(
      ["a", join("Alice")],
      ["b", join("Bob")],
      ["b", vote("5")],
      ["a", { type: "setSpectator", isSpectator: true }],
    );
    expect(room.phase).toBe("countdown");
  });

  it("starts the countdown when the last player still thinking leaves", () => {
    const room = play(["a", join("Alice")], ["b", join("Bob")], ["a", vote("3")]);
    expect(leave(room, "b").phase).toBe("countdown");
  });

  it("does not count down in an empty room", () => {
    expect(leave(play(["a", join("Alice")]), "a").phase).toBe("voting");
  });

  it("lets a player change their vote during the countdown", () => {
    const room = play(["a", join("Alice")], ["a", vote("3")], ["a", vote("8")]);
    expect(room.phase).toBe("countdown");
    expect(room.participants.a?.vote).toBe("8");
  });

  it("goes back to voting when a vote is taken back during the countdown", () => {
    const room = play(["a", join("Alice")], ["a", vote("3")], ["a", { type: "unvote" }]);
    expect(room.phase).toBe("voting");
    expect(room.participants.a?.vote).toBeNull();
  });

  it("goes back to voting when a new player joins during the countdown", () => {
    const room = play(["a", join("Alice")], ["a", vote("3")], ["b", join("Bob")]);
    expect(room.phase).toBe("voting");
  });

  it("finishes the countdown with a reveal", () => {
    const room = play(["a", join("Alice")], ["a", vote("3")], ["a", { type: "reveal" }]);
    expect(room.phase).toBe("revealed");
  });
});

describe("unvote", () => {
  it("clears your vote while voting", () => {
    const room = play(
      ["a", join("Alice")],
      ["b", join("Bob")],
      ["a", vote("3")],
      ["a", { type: "unvote" }],
    );
    expect(room.participants.a?.vote).toBeNull();
  });

  it("can't take a vote back once the cards are revealed", () => {
    const revealed = play(["a", join("Alice")], ["a", vote("3")], ["a", { type: "reveal" }]);
    expect(applyMessage(revealed, "a", { type: "unvote" })).toBe(revealed);
  });

  it("changes nothing when you haven't voted", () => {
    const room = play(["a", join("Alice")], ["b", join("Bob")]);
    expect(applyMessage(room, "a", { type: "unvote" })).toBe(room);
  });
});

describe("reveal", () => {
  it("reveals whoever has voted so far", () => {
    expect(play(["a", join("Alice")], ["a", { type: "reveal" }]).phase).toBe("revealed");
  });
});

describe("newRound", () => {
  it("clears every vote and goes back to voting", () => {
    const room = play(
      ["a", join("Alice")],
      ["a", vote("5")],
      ["a", { type: "reveal" }],
      ["a", { type: "newRound" }],
    );
    expect(room.phase).toBe("voting");
    expect(room.participants.a?.vote).toBeNull();
  });

  it("ignores a new round that arrives before the reveal", () => {
    const room = play(["a", join("Alice")], ["b", join("Bob")], ["a", vote("5")]);
    expect(applyMessage(room, "b", { type: "newRound" })).toBe(room);
  });
});

describe("changeDeck", () => {
  it("switches deck, clears votes and goes back to voting", () => {
    const room = play(
      ["a", join("Alice")],
      ["b", join("Bob")],
      ["a", vote("5")],
      ["a", { type: "changeDeck", deck: "tshirt" }],
    );
    expect(room.deck).toBe("tshirt");
    expect(room.phase).toBe("voting");
    expect(room.participants.a?.vote).toBeNull();
  });
});

describe("rename", () => {
  it("trims the name and keeps the vote and observer setting", () => {
    const room = play(
      ["a", join("Alice")],
      ["b", join("Bob")],
      ["a", vote("5")],
      ["a", { type: "rename", name: "  Alicia  " }],
    );
    expect(room.participants.a).toMatchObject({ name: "Alicia", vote: "5", isSpectator: false });
  });

  it("caps the name at 24 characters", () => {
    expect(
      play(["a", join("Alice")], ["a", { type: "rename", name: "A".repeat(100) }]).participants.a
        ?.name,
    ).toBe("A".repeat(24));
  });

  it("ignores a blank name", () => {
    const room = play(["a", join("Alice")]);
    expect(applyMessage(room, "a", { type: "rename", name: "   " })).toBe(room);
  });

  it("ignores someone who never joined", () => {
    const room = createRoom();
    expect(applyMessage(room, "ghost", { type: "rename", name: "Ghost" })).toBe(room);
  });
});

describe("setSpectator", () => {
  it("switches a player to observing and discards their vote", () => {
    const room = play(
      ["a", join("Alice")],
      ["b", join("Bob")],
      ["a", vote("5")],
      ["a", { type: "setSpectator", isSpectator: true }],
    );
    expect(room.participants.a).toMatchObject({ isSpectator: true, vote: null });
  });

  it("switches an observer back to playing", () => {
    expect(
      play(["a", join("Alice", true)], ["a", { type: "setSpectator", isSpectator: false }])
        .participants.a?.isSpectator,
    ).toBe(false);
  });

  it("ignores someone who never joined", () => {
    const room = createRoom();
    expect(applyMessage(room, "ghost", { type: "setSpectator", isSpectator: true })).toBe(room);
  });
});

describe("leaving", () => {
  it("removes the participant", () => {
    expect(leave(play(["a", join("Alice")]), "a").participants.a).toBeUndefined();
  });

  it("leaves the room unchanged for someone who never joined", () => {
    const room = createRoom();
    expect(leave(room, "ghost")).toBe(room);
  });
});

describe("players and votedCount", () => {
  it("count players, not observers", () => {
    const room = play(
      ["a", join("Alice")],
      ["b", join("Bob")],
      ["o", join("Olive", true)],
      ["a", vote("3")],
    );
    expect(players(room).map((p) => p.id)).toStrictEqual(["a", "b"]);
    expect(votedCount(room)).toBe(1);
  });
});

describe("state is never changed in place", () => {
  it("returns a new room and leaves the old one as it was", () => {
    const before = play(["a", join("Alice")], ["b", join("Bob")]);
    const snapshot = structuredClone(before);
    applyMessage(before, "a", vote("5"));
    applyMessage(before, "a", { type: "newRound" });
    leave(before, "b");
    expect(before).toStrictEqual(snapshot);
  });
});
