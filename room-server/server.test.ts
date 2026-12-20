import type { Connection } from "partyserver";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { routePartykitRequest, reportError } = vi.hoisted(() => ({
  routePartykitRequest: vi.fn(),
  reportError: vi.fn(),
}));
vi.mock("partyserver", () => ({
  Server: class {
    getConnections = vi.fn((): Connection[] => []);
    constructor(public ctx: DurableObjectState) {}
  },
  routePartykitRequest,
}));
vi.mock("./telemetry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./telemetry")>()),
  reportError,
}));

import {
  AUTO_REVEAL_DELAY_MS,
  MAX_CONNECTIONS_PER_ROOM,
  MAX_MESSAGE_LENGTH,
  MAX_MESSAGES_PER_SECOND,
} from "../lib/types";
import worker, { PokerRoom } from "./server";

function makeConn(id: string): Connection {
  return { id, send: vi.fn(), close: vi.fn() } as unknown as Connection;
}

function send(room: PokerRoom, conn: Connection, msg: object) {
  room.onMessage(conn, JSON.stringify(msg));
}

const connections = new WeakMap<PokerRoom, Connection[]>();

function connectedTo(room: PokerRoom): Connection[] {
  const existing = connections.get(room);
  if (existing) return existing;
  const created: Connection[] = [];
  connections.set(room, created);
  vi.mocked(room.getConnections).mockReturnValue(created);
  return created;
}

function join(room: PokerRoom, conn: Connection, name: string, isSpectator = false) {
  const connected = connectedTo(room);
  if (!connected.includes(conn)) connected.push(conn);
  send(room, conn, { type: "join", name, isSpectator });
}

function newRoom(): PokerRoom {
  return new PokerRoom({} as DurableObjectState, {} as Env);
}

function closes(conn: Connection): unknown[][] {
  return vi.mocked(conn.close).mock.calls;
}

function sent(conn: Connection): unknown[][] {
  return vi.mocked(conn.send).mock.calls;
}

function sentTo(room: PokerRoom): number {
  return connectedTo(room).reduce((n, conn) => n + sent(conn).length, 0);
}

function stateOf(room: PokerRoom) {
  return [JSON.stringify({ type: "state", ...room.state })];
}

describe("PokerRoom", () => {
  let room: PokerRoom;

  beforeEach(() => {
    room = newRoom();
  });

  it("applies each message to the room and sends everyone the new state", () => {
    const alice = makeConn("conn-1");
    join(room, alice, "Alice");
    send(room, alice, { type: "vote", value: "5" });
    expect(room.state.phase).toBe("countdown");
    expect(sent(alice).at(-1)).toStrictEqual(stateOf(room));
  });

  it("keeps a vote out of other people's messages until the reveal", () => {
    const alice = makeConn("conn-1");
    const bob = makeConn("conn-2");
    join(room, alice, "Alice");
    join(room, bob, "Bob");
    send(room, alice, { type: "vote", value: "5" });
    expect(String(sent(bob).at(-1))).not.toContain('"vote":"5"');
    expect(String(sent(bob).at(-1))).toContain('"vote":"hidden"');
    expect(String(sent(alice).at(-1))).toContain('"vote":"5"');

    send(room, bob, { type: "reveal" });
    expect(String(sent(bob).at(-1))).toContain('"vote":"5"');
  });

  it("sends nothing when a message changes nothing", () => {
    const alice = makeConn("conn-1");
    join(room, alice, "Alice", true);
    const before = sentTo(room);
    send(room, alice, { type: "vote", value: "5" });
    expect(sentTo(room)).toBe(before);
  });

  it("removes a closed connection and tells everyone left", () => {
    const alice = makeConn("conn-1");
    const bob = makeConn("conn-2");
    join(room, alice, "Alice");
    join(room, bob, "Bob");
    send(room, alice, { type: "vote", value: "3" });
    connectedTo(room).pop();
    room.onClose(bob);
    expect(room.state.participants["conn-2"]).toBeUndefined();
    expect(room.state.phase).toBe("countdown");
    expect(sent(alice).at(-1)).toStrictEqual(stateOf(room));
  });

  describe("auto-reveal countdown", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("reveals the cards once the countdown runs out", () => {
      expect.hasAssertions();
      vi.useFakeTimers();
      const alice = makeConn("conn-1");
      join(room, alice, "Alice");
      send(room, alice, { type: "vote", value: "5" });
      vi.advanceTimersByTime(AUTO_REVEAL_DELAY_MS - 1);
      expect(room.state.phase).toBe("countdown");
      vi.advanceTimersByTime(1);
      expect(room.state.phase).toBe("revealed");
      expect(sent(alice).at(-1)).toStrictEqual(stateOf(room));
    });

    it("doesn't reveal when a vote is taken back before the countdown runs out", () => {
      expect.hasAssertions();
      vi.useFakeTimers();
      const alice = makeConn("conn-1");
      join(room, alice, "Alice");
      send(room, alice, { type: "vote", value: "5" });
      send(room, alice, { type: "unvote" });
      vi.advanceTimersByTime(AUTO_REVEAL_DELAY_MS);
      expect(room.state.phase).toBe("voting");
    });

    it("starts the countdown again from the top after a vote is taken back and given again", () => {
      expect.hasAssertions();
      vi.useFakeTimers();
      const alice = makeConn("conn-1");
      join(room, alice, "Alice");
      send(room, alice, { type: "vote", value: "5" });
      vi.advanceTimersByTime(AUTO_REVEAL_DELAY_MS - 100);
      send(room, alice, { type: "unvote" });
      send(room, alice, { type: "vote", value: "8" });
      vi.advanceTimersByTime(200);
      expect(room.state.phase).toBe("countdown");
      vi.advanceTimersByTime(AUTO_REVEAL_DELAY_MS);
      expect(room.state.phase).toBe("revealed");
    });
  });

  describe("onConnect", () => {
    it("sends current state to new connection", () => {
      const conn = makeConn("conn-1");
      room.onConnect(conn);
      expect(conn.send).toHaveBeenCalledWith(
        JSON.stringify({
          type: "state",
          participants: {},
          phase: "voting",
          deck: "fibonacci",
          lastRound: null,
        }),
      );
    });

    it("lets the last person in when the room is at the cap", () => {
      const conn = makeConn("conn-1");
      vi.mocked(room.getConnections).mockReturnValue(Array(MAX_CONNECTIONS_PER_ROOM).fill(conn));
      room.onConnect(conn);
      expect(closes(conn)).toHaveLength(0);
      expect(conn.send).toHaveBeenCalled();
    });

    it("turns away a connection once the room is full", () => {
      const conn = makeConn("conn-1");
      vi.mocked(room.getConnections).mockReturnValue(
        Array(MAX_CONNECTIONS_PER_ROOM + 1).fill(conn),
      );
      room.onConnect(conn);
      expect(closes(conn)).toStrictEqual([[4000, "Room is full"]]);
      expect(conn.send).not.toHaveBeenCalled();
    });
  });
});

describe("bad messages", () => {
  let room: PokerRoom;
  let alice: Connection;

  beforeEach(() => {
    room = newRoom();
    alice = makeConn("alice");
    join(room, alice, "Alice");
    vi.clearAllMocks();
  });

  function expectIgnored(raw: string) {
    const before = JSON.stringify(room.state);
    expect(() => room.onMessage(alice, raw)).not.toThrow();
    expect(JSON.stringify(room.state)).toBe(before);
    expect(sent(alice)).toHaveLength(0);
  }

  it.each([
    ["malformed JSON", "{not json"],
    ["JSON null", "null"],
    ["a JSON string", '"vote"'],
    ["a JSON array", "[1,2]"],
    ["an unknown type", JSON.stringify({ type: "explode" })],
    ["a missing type", JSON.stringify({ name: "Mallory" })],
    ["vote without a value", JSON.stringify({ type: "vote" })],
    ["vote with a non-string value", JSON.stringify({ type: "vote", value: 5 })],
    ["vote not in the current deck", JSON.stringify({ type: "vote", value: "XL" })],
    ["vote with an arbitrary string", JSON.stringify({ type: "vote", value: "x".repeat(1000) })],
    ["rename without a name", JSON.stringify({ type: "rename" })],
    ["rename with a non-string name", JSON.stringify({ type: "rename", name: 42 })],
    [
      "setSpectator with a non-boolean",
      JSON.stringify({ type: "setSpectator", isSpectator: "yes" }),
    ],
    ["changeDeck to an unknown deck", JSON.stringify({ type: "changeDeck", deck: "emoji" })],
    ["changeDeck without a deck", JSON.stringify({ type: "changeDeck" })],
  ])("ignores %s", (_label, raw) => {
    expectIgnored(raw);
  });

  it("keeps working for everyone after junk", () => {
    const bob = makeConn("bob");
    room.onMessage(alice, "{not json");
    join(room, bob, "Bob");
    send(room, alice, { type: "vote", value: "3" });
    send(room, bob, { type: "vote", value: "5" });
    expect(room.state.phase).toBe("countdown");
    expect(sent(alice).length).toBeGreaterThan(0);
  });

  describe("join", () => {
    function joinRaw(conn: Connection, msg: object) {
      room.onMessage(
        conn,
        JSON.stringify({ type: "join", name: "Bob", isSpectator: false, ...msg }),
      );
    }

    it.each([
      ["an empty name", { name: "" }],
      ["a whitespace-only name", { name: "   " }],
      ["a non-string name", { name: 7 }],
      ["a non-boolean isSpectator", { isSpectator: "no" }],
    ])("rejects %s", (_label, msg) => {
      const bob = makeConn("bob");
      joinRaw(bob, msg);
      expect(room.state.participants.bob).toBeUndefined();
      expect(sent(alice)).toHaveLength(0);
    });

    it("trims the name", () => {
      const bob = makeConn("bob");
      joinRaw(bob, { name: "  Bob  " });
      expect(room.state.participants.bob!.name).toBe("Bob");
    });

    it("caps the name at 24 characters", () => {
      const bob = makeConn("bob");
      joinRaw(bob, { name: "B".repeat(100) });
      expect(room.state.participants.bob!.name).toBe("B".repeat(24));
    });
  });
});

describe("message limits", () => {
  let room: PokerRoom;
  let alice: Connection;

  beforeEach(() => {
    vi.useFakeTimers();
    room = newRoom();
    alice = makeConn("alice");
    join(room, alice, "Alice");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function flood(count: number) {
    for (let i = 0; i < count; i++) {
      send(room, alice, { type: i % 2 === 0 ? "vote" : "unvote", value: "5" });
    }
  }

  it("lets a busy person through", () => {
    flood(MAX_MESSAGES_PER_SECOND - 1);
    expect(closes(alice)).toHaveLength(0);
  });

  it("disconnects a connection that floods the room", () => {
    flood(MAX_MESSAGES_PER_SECOND + 1);
    expect(closes(alice)).toStrictEqual([[1008, "Too many messages"]]);
  });

  it("ignores messages after disconnecting a flooder", () => {
    flood(MAX_MESSAGES_PER_SECOND + 1);
    const before = JSON.stringify(room.state);
    send(room, alice, { type: "rename", name: "Mallory" });
    expect(JSON.stringify(room.state)).toBe(before);
  });

  it("starts counting again each second", () => {
    flood(MAX_MESSAGES_PER_SECOND - 1);
    vi.advanceTimersByTime(1000);
    flood(MAX_MESSAGES_PER_SECOND - 1);
    expect(closes(alice)).toHaveLength(0);
  });

  it("ignores an oversized message", () => {
    const before = JSON.stringify(room.state);
    room.onMessage(
      alice,
      JSON.stringify({ type: "rename", name: "B", pad: "x".repeat(MAX_MESSAGE_LENGTH) }),
    );
    expect(JSON.stringify(room.state)).toBe(before);
  });
});

describe("errors", () => {
  const waitUntil = vi.fn();
  let room: PokerRoom;

  beforeEach(() => {
    reportError.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
    room = new PokerRoom({ waitUntil } as unknown as DurableObjectState, {} as Env);
  });

  it("reports a failing message handler and keeps the room up", () => {
    const boom = new Error("send failed");
    const alice = makeConn("conn-1");
    vi.spyOn(alice, "send").mockImplementationOnce(() => {
      throw boom;
    });
    expect(() => join(room, alice, "Alice")).not.toThrow();
    expect(reportError).toHaveBeenCalledWith(boom, "PokerRoom.onMessage", expect.any(Function));

    const send = Promise.resolve();
    reportError.mock.calls[0]![2](send);
    expect(waitUntil).toHaveBeenCalledWith(send);

    join(room, makeConn("conn-2"), "Bob");
    expect(Object.keys(room.state.participants)).toEqual(["conn-1", "conn-2"]);
  });

  it("closes a connection whose setup fails", () => {
    const conn = makeConn("conn-1");
    vi.mocked(conn.send).mockImplementationOnce(() => {
      throw new Error("socket gone");
    });
    room.onConnect(conn);
    expect(reportError).toHaveBeenCalledWith(
      expect.any(Error),
      "PokerRoom.onConnect",
      expect.any(Function),
    );
    expect(closes(conn)).toStrictEqual([[1011, "Server error"]]);
  });
});

describe("worker fetch", () => {
  const env = {} as Env;
  const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
  const requestFrom = (origin?: string) =>
    new Request(
      "http://localhost/parties/main/room-1",
      origin ? { headers: { Origin: origin } } : undefined,
    );

  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    routePartykitRequest.mockReset();
    reportError.mockReset();
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it.each([
    "https://planning-poker-eta-neon.vercel.app",
    "https://planning-poker.scottmacleod.co",
    "https://planning-poker-9q72zv2vu-scottwmacleods-projects.vercel.app",
    "https://planning-poker-git-some-branch-scottwmacleods-projects.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ])("hands party requests from %s to the room server", async (origin) => {
    const request = requestFrom(origin);
    const response = new Response("ok");
    routePartykitRequest.mockResolvedValueOnce(response);
    expect(await worker.fetch(request, env, ctx)).toBe(response);
    expect(routePartykitRequest).toHaveBeenCalledWith(request, env);
  });

  it.each([
    ["another site", "https://evil.example"],
    ["another Vercel site", "https://planning-poker-copy.vercel.app"],
    ["a lookalike domain", "https://planning-poker-eta-neon.vercel.app.evil.example"],
    ["plain http to the custom domain", "http://planning-poker.scottmacleod.co"],
    ["a lookalike of the custom domain", "https://planning-poker.scottmacleod.co.evil.example"],
    ["a sibling subdomain", "https://other.scottmacleod.co"],
    ["plain http to production", "http://planning-poker-eta-neon.vercel.app"],
    ["no origin", undefined],
  ])("refuses requests from %s", async (_, origin) => {
    const res = await worker.fetch(requestFrom(origin), env, ctx);
    expect(res.status).toBe(403);
    expect(routePartykitRequest).not.toHaveBeenCalled();
  });

  it("warns with the origin for an unknown browser origin", async () => {
    expect.hasAssertions();
    await worker.fetch(requestFrom("https://evil.example"), env, ctx);
    expect(warn).toHaveBeenCalledWith({
      message: "origin refused",
      origin: "https://evil.example",
    });
  });

  it("refuses a request with no origin without logging a warning", async () => {
    expect.hasAssertions();
    await worker.fetch(requestFrom(), env, ctx);
    expect(warn).not.toHaveBeenCalled();
  });

  it("returns 404 for anything else", async () => {
    routePartykitRequest.mockResolvedValueOnce(null);
    const res = await worker.fetch(requestFrom("http://localhost:3000"), env, ctx);
    expect(res.status).toBe(404);
  });

  it("reports a failed request and answers 500", async () => {
    const boom = new Error("room unreachable");
    routePartykitRequest.mockRejectedValueOnce(boom);
    const res = await worker.fetch(requestFrom("http://localhost:3000"), env, ctx);
    expect(res.status).toBe(500);
    expect(reportError).toHaveBeenCalledWith(boom, "fetch", expect.any(Function));
  });
});

describe("worker entry", () => {
  it("exports only the fetch handler and Durable Object classes", async () => {
    const entry = await import("./server");
    for (const [name, value] of Object.entries(entry)) {
      expect(
        typeof value === "function" || (name === "default" && typeof value === "object"),
        name,
      ).toBe(true);
    }
  });
});
