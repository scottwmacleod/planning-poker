import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Participant, RoomState } from "../lib/types";
import {
  beforeSend,
  scrubRoomIds,
  startAnalytics,
  trackRoomCreated,
  trackRoomJoined,
  trackSent,
} from "./analytics";
import { NOTHING_YET, ownVoteReducer } from "./ownVote";

const { capture, startPostHog } = vi.hoisted(() => ({
  capture: vi.fn(),
  startPostHog: vi.fn<(config: { options: Record<string, unknown> }) => void>(),
}));
vi.mock("../vendor/base/tooling/analytics/sm-posthog.js", () => ({
  capture,
  startPostHog,
}));

beforeEach(() => capture.mockClear());

function player(id: string, vote: string | null): Participant {
  return { id, name: id, isObserver: false, vote };
}

function roomOf(...participants: Participant[]): RoomState {
  return {
    participants: Object.fromEntries(participants.map((p) => [p.id, p])),
    phase: "voting",
    deck: "fibonacci",
    lastRound: null,
    topic: "",
  };
}

function shownAfterVote(room: RoomState, value: string): RoomState {
  const joined = ownVoteReducer(NOTHING_YET, { type: "received", room });
  const message = { type: "vote", value } as const;
  const { shown } = ownVoteReducer(joined, { type: "sent", selfId: "me", message });
  if (shown === null) throw new Error("No room to show");
  return shown;
}

describe("goal events", () => {
  it("sends room_created with no properties", () => {
    trackRoomCreated("abc12345");
    expect(capture).toHaveBeenCalledExactlyOnceWith("room_created");
  });

  it("marks the creator on room_joined, and nobody else", () => {
    trackRoomCreated("mine1234");
    capture.mockClear();
    trackRoomJoined("mine1234", 120.4);
    trackRoomJoined("other999", 80.6);
    expect(capture.mock.calls).toStrictEqual([
      ["room_joined", { is_creator: true, socket_ms: 120 }],
      ["room_joined", { is_creator: false, socket_ms: 81 }],
    ]);
  });

  it("adds load_ms to room_joined only when the visit began on the room", () => {
    window.history.replaceState(null, "", "/room/landed12");
    try {
      trackRoomJoined("landed12", 50);
      expect(capture).toHaveBeenCalledExactlyOnceWith("room_joined", {
        is_creator: false,
        socket_ms: 50,
        load_ms: expect.any(Number),
      });
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("sends only the deck with a vote and only the count on a flip", () => {
    const room = roomOf(player("me", null), player("them", null));
    trackSent(room, "me", { type: "vote", value: "3" });
    trackSent(room, "me", { type: "reveal" });
    expect(capture.mock.calls).toStrictEqual([
      ["vote_cast", { deck: "fibonacci" }],
      ["votes_revealed", { voters: 0, auto: false }],
    ]);
  });

  it("counts the automatic reveal when the last player votes", () => {
    trackSent(roomOf(player("me", null), player("them", "5")), "me", { type: "vote", value: "3" });
    expect(capture.mock.calls).toStrictEqual([
      ["vote_cast", { deck: "fibonacci" }],
      ["votes_revealed", { voters: 2, auto: true }],
    ]);
  });

  it("counts the automatic reveal for a player voting alone", () => {
    trackSent(roomOf(player("me", null)), "me", { type: "vote", value: "3" });
    expect(capture).toHaveBeenCalledWith("votes_revealed", { voters: 1, auto: true });
  });

  it("counts the automatic reveal when the last player still thinking starts observing", () => {
    trackSent(roomOf(player("me", null), player("them", "5")), "me", {
      type: "setObserver",
      isObserver: true,
    });
    expect(capture).toHaveBeenCalledExactlyOnceWith("votes_revealed", { voters: 1, auto: true });
  });

  it("sends no reveal while another player has still to vote", () => {
    trackSent(roomOf(player("me", "3"), player("them", null)), "me", { type: "vote", value: "5" });
    expect(capture).toHaveBeenCalledExactlyOnceWith("vote_cast", { deck: "fibonacci" });
  });

  it("sends no vote the room would ignore", () => {
    trackSent(roomOf({ ...player("me", null), isObserver: true }), "me", {
      type: "vote",
      value: "3",
    });
    trackSent(roomOf(player("them", null)), "me", { type: "vote", value: "3" });
    expect(capture).not.toHaveBeenCalled();
  });

  it("counts one automatic reveal when the last voter changes card before the server answers", () => {
    const room = roomOf(player("me", null), player("them", "hidden"));
    trackSent(room, "me", { type: "vote", value: "3" });
    trackSent(shownAfterVote(room, "3"), "me", { type: "vote", value: "5" });
    expect(capture.mock.calls).toStrictEqual([
      ["vote_cast", { deck: "fibonacci" }],
      ["votes_revealed", { voters: 2, auto: true }],
      ["vote_cast", { deck: "fibonacci" }],
    ]);
  });

  it("sends no reveal once the cards are already showing", () => {
    trackSent({ ...roomOf(player("me", "3")), phase: "revealed" }, "me", { type: "reveal" });
    expect(capture).not.toHaveBeenCalled();
  });

  it("sends nothing for messages that are not goals", () => {
    const room = roomOf(player("me", null), player("them", null));
    trackSent(room, "me", { type: "rename", name: "Bea" });
    trackSent(room, "me", { type: "newRound" });
    trackSent(room, "me", { type: "changeDeck", deck: "tshirt" });
    expect(capture).not.toHaveBeenCalled();
  });
});

describe("scrubRoomIds", () => {
  it("replaces the room id in a path and a full URL", () => {
    expect(scrubRoomIds("/room/abc12345")).toBe("/room/:id");
    expect(scrubRoomIds("https://example.com/room/abc12345?x=1#y")).toBe(
      "https://example.com/room/:id?x=1#y",
    );
  });

  it("leaves other paths alone", () => {
    expect(scrubRoomIds("/")).toBe("/");
  });
});

describe("beforeSend", () => {
  it("strips room ids from every URL property and keeps the rest", () => {
    const event = beforeSend({
      event: "$pageview",
      properties: {
        $current_url: "https://x.test/room/abc12345",
        $pathname: "/room/abc12345",
        $referrer: "https://x.test/room/zzz99999",
        $screen_width: 390,
        product: "planning-poker",
      },
    });
    expect(event.properties).toStrictEqual({
      $current_url: "https://x.test/room/:id",
      $pathname: "/room/:id",
      $referrer: "https://x.test/room/:id",
      $screen_width: 390,
      product: "planning-poker",
    });
  });

  it("strips room ids from nested exception frames", () => {
    const event = beforeSend({
      properties: {
        $exception_list: [
          {
            type: "Error",
            value: "boom at /room/abc12345",
            stacktrace: {
              frames: [{ filename: "https://x.test/room/abc12345/app.js", lineno: 3 }],
            },
          },
        ],
      },
    });
    expect(event.properties).toStrictEqual({
      $exception_list: [
        {
          type: "Error",
          value: "boom at /room/:id",
          stacktrace: { frames: [{ filename: "https://x.test/room/:id/app.js", lineno: 3 }] },
        },
      ],
    });
  });

  it("passes a dropped event through", () => {
    expect(beforeSend(null)).toBeNull();
  });
});

describe("starting analytics", () => {
  it("turns off PostHog surveys, so their script is never fetched", () => {
    startAnalytics();
    expect(startPostHog.mock.lastCall?.[0].options.disable_surveys).toBe(true);
  });
});
