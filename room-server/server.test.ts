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

function makeConn(id: string, key?: string): Connection {
  const conn = {
    id,
    uri: key === undefined ? null : `https://rooms.example/parties/main/room?_pk=${id}&key=${key}`,
    readyState: WebSocket.OPEN,
    state: null as unknown,
    send: vi.fn(),
    close: vi.fn(),
    setState(next: unknown) {
      conn.state = structuredClone(next);
      return conn.state;
    },
  };
  return conn as unknown as Connection;
}

function send(room: PokerRoom, conn: Connection, msg: object) {
  room.onMessage(conn, JSON.stringify(msg));
}

function roomOf(size: number, last: Connection): Connection[] {
  return [...Array.from({ length: size - 1 }, (_, i) => makeConn(`other-${i}`)), last];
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

function join(room: PokerRoom, conn: Connection, name: string, isObserver = false) {
  const connected = connectedTo(room);
  if (!connected.includes(conn)) connected.push(conn);
  send(room, conn, { type: "join", name, isObserver });
}

const setWebSocketAutoResponse = vi.fn<DurableObjectState["setWebSocketAutoResponse"]>();

function newRoom(): PokerRoom {
  vi.stubGlobal("WebSocketRequestResponsePair", Array);
  return new PokerRoom({ setWebSocketAutoResponse } as unknown as DurableObjectState, {} as Env);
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

  it("sends everyone the round name", () => {
    const alice = makeConn("conn-1");
    const bob = makeConn("conn-2");
    join(room, alice, "Alice");
    join(room, bob, "Bob");
    send(room, alice, { type: "setTopic", topic: "Login page" });
    expect(JSON.parse(String(sent(bob).at(-1)?.[0]))).toMatchObject({ topic: "Login page" });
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

  it("ignores a late vote from a connection it has already closed", () => {
    const alice = makeConn("conn-1");
    join(room, alice, "Alice");
    send(room, alice, { type: "vote", value: "5" });
    const old: Connection = Object.assign(makeConn("conn-1"), { readyState: WebSocket.CLOSING });
    send(room, old, { type: "vote", value: "8" });
    expect(room.state.participants["conn-1"]?.vote).toBe("5");
  });

  it("ignores a tap that was waiting for the connection to come back until you've rejoined", () => {
    const old = makeConn("conn-1");
    const bob = makeConn("conn-2");
    join(room, old, "Alice");
    join(room, bob, "Bob");
    send(room, bob, { type: "vote", value: "3" });
    const back = makeConn("conn-1");
    connectedTo(room).splice(0, 1, back);
    room.onConnect(back);
    send(room, bob, { type: "vote", value: "5" });
    send(room, back, { type: "vote", value: "8" });
    join(room, back, "Alice");
    expect(room.state.phase).toBe("voting");
    expect(room.state.participants["conn-1"]?.vote).toBeNull();
    send(room, back, { type: "vote", value: "5" });
    expect(room.state.participants["conn-1"]?.vote).toBe("5");
  });

  it("ignores a tap from an earlier round", () => {
    const alice = makeConn("conn-1");
    join(room, alice, "Alice");
    join(room, makeConn("conn-2"), "Bob");
    const { round } = room.state;
    send(room, alice, { type: "reveal", round });
    send(room, alice, { type: "newRound", round });
    send(room, alice, { type: "vote", value: "5", round });
    send(room, alice, { type: "reveal", round });
    send(room, alice, { type: "changeDeck", deck: "tshirt", round });
    expect(room.state).toMatchObject({ phase: "voting", deck: "fibonacci", round: round + 1 });
    expect(room.state.participants["conn-1"]?.vote).toBeNull();
    send(room, alice, { type: "vote", value: "5", round: round + 1 });
    expect(room.state.participants["conn-1"]?.vote).toBe("5");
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
      expect(conn.send).toHaveBeenNthCalledWith(1, "pong");
      expect(sent(conn).slice(1)).toStrictEqual([stateOf(room)]);
    });

    it("lets the last person in when the room is at the cap", () => {
      const conn = makeConn("conn-1");
      vi.mocked(room.getConnections).mockReturnValue(roomOf(MAX_CONNECTIONS_PER_ROOM, conn));
      room.onConnect(conn);
      expect(closes(conn)).toHaveLength(0);
      expect(conn.send).toHaveBeenCalled();
    });

    it("turns away a connection once the room is full", () => {
      const conn = makeConn("conn-1");
      vi.mocked(room.getConnections).mockReturnValue(roomOf(MAX_CONNECTIONS_PER_ROOM + 1, conn));
      room.onConnect(conn);
      expect(closes(conn)).toStrictEqual([[4000, "Room is full"]]);
      expect(conn.send).not.toHaveBeenCalled();
    });
  });
});

function votesIn(room: PokerRoom) {
  return Object.values(room.state.participants).map((p) => [p.name, p.vote]);
}

describe("waking after a sleep", () => {
  let room: PokerRoom;
  let alice: Connection;
  let bob: Connection;

  function enter(conn: Connection, name?: string) {
    connectedTo(room).push(conn);
    room.onConnect(conn);
    if (name !== undefined) join(room, conn, name);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    room = newRoom();
    alice = makeConn("alice");
    bob = makeConn("bob");
    enter(alice, "Alice");
    enter(bob, "Bob");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function sleepAndWake(open: Connection[] = connectedTo(room)): PokerRoom {
    vi.clearAllTimers();
    const woken = newRoom();
    connectedTo(woken).push(...open);
    woken.onStart();
    return woken;
  }

  it("opts in to hibernation", () => {
    expect(PokerRoom.options.hibernate).toBe(true);
  });

  it("comes back exactly as it was, whatever order the connections are listed in", () => {
    const zed = makeConn("0");
    enter(zed, "Zed");
    const carol = makeConn("carol");
    enter(carol, "Carol");
    send(room, alice, { type: "changeDeck", deck: "tshirt" });
    send(room, alice, { type: "vote", value: "XL" });
    const woken = sleepAndWake([carol, bob, zed, alice]);
    expect(JSON.stringify(woken.state)).toBe(JSON.stringify(room.state));
  });

  it("keeps the round name", () => {
    send(room, alice, { type: "setTopic", topic: "Login page" });
    expect(sleepAndWake([bob, alice]).state.topic).toBe("Login page");
  });

  it("leaves pings to Cloudflare, so they don't keep the room awake", () => {
    setWebSocketAutoResponse.mockClear();
    sleepAndWake();
    expect(setWebSocketAutoResponse.mock.calls).toStrictEqual([[["ping", "pong"]]]);
  });

  it("starts empty when nobody is connected", () => {
    expect(sleepAndWake([]).state).toStrictEqual(newRoom().state);
  });

  it("keeps votes hidden from other people", () => {
    send(room, alice, { type: "vote", value: "5" });
    const woken = sleepAndWake();
    send(woken, bob, { type: "rename", name: "Rob" });
    expect(String(sent(bob).at(-1))).toContain('"vote":"hidden"');
    expect(String(sent(bob).at(-1))).not.toContain('"vote":"5"');
    expect(String(sent(alice).at(-1))).toContain('"vote":"5"');
  });

  it("can still undo a new round", () => {
    send(room, alice, { type: "vote", value: "5" });
    send(room, bob, { type: "reveal" });
    send(room, bob, { type: "newRound" });
    const woken = sleepAndWake();
    expect(woken.state.lastRound).toStrictEqual({ alice: "5" });
    send(woken, bob, { type: "restoreRound" });
    expect(woken.state.phase).toBe("revealed");
    expect(votesIn(woken)).toStrictEqual([
      ["Alice", "5"],
      ["Bob", null],
    ]);
  });

  it("removes the person whose leaving woke it, and reveals if they were the last to vote", () => {
    send(room, alice, { type: "vote", value: "5" });
    const woken = sleepAndWake([alice]);
    woken.onClose(bob);
    expect(woken.state.phase).toBe("countdown");
    expect(sent(alice).at(-1)).toStrictEqual(stateOf(woken));
    vi.advanceTimersByTime(AUTO_REVEAL_DELAY_MS);
    expect(woken.state.phase).toBe("revealed");
    expect(votesIn(woken)).toStrictEqual([["Alice", "5"]]);
  });

  it("gives a leaver their last vote back if they return before an undo", () => {
    send(room, bob, { type: "vote", value: "3" });
    send(room, alice, { type: "reveal" });
    send(room, alice, { type: "newRound" });
    const woken = sleepAndWake([alice]);
    woken.onClose(bob);
    join(woken, makeConn("bob"), "Bob");
    send(woken, alice, { type: "restoreRound" });
    expect(votesIn(woken)).toStrictEqual([
      ["Alice", null],
      ["Bob", "3"],
    ]);
  });

  it("keeps the deck when the only person refreshes", () => {
    send(room, alice, { type: "changeDeck", deck: "tshirt" });
    const woken = sleepAndWake([]);
    woken.onClose(alice);
    expect(woken.state).toStrictEqual({
      participants: {},
      phase: "voting",
      deck: "tshirt",
      lastRound: null,
      topic: "",
      round: room.state.round,
    });
  });

  it("learns the room from someone who hasn't joined yet", () => {
    send(room, alice, { type: "changeDeck", deck: "tshirt" });
    const carol = makeConn("carol");
    enter(carol);
    const woken = sleepAndWake([carol]);
    expect(woken.state.deck).toBe("tshirt");
    expect(votesIn(woken)).toStrictEqual([]);
  });

  it("restarts the countdown", () => {
    send(room, alice, { type: "vote", value: "5" });
    send(room, bob, { type: "vote", value: "8" });
    const woken = sleepAndWake();
    expect(woken.state.phase).toBe("countdown");
    vi.advanceTimersByTime(AUTO_REVEAL_DELAY_MS);
    expect(woken.state.phase).toBe("revealed");
    expect(sent(alice).at(-1)).toStrictEqual(stateOf(woken));
  });

  it("keeps a full room, without the person it turned away", () => {
    for (let i = 2; i < MAX_CONNECTIONS_PER_ROOM; i++) enter(makeConn(`p${i}`), `P${i}`);
    const extra = makeConn("extra");
    connectedTo(room).push(extra);
    room.onConnect(extra);
    expect(closes(extra)).toStrictEqual([[4000, "Room is full"]]);
    const woken = sleepAndWake();
    expect(JSON.stringify(woken.state)).toBe(JSON.stringify(room.state));
    expect(Object.keys(woken.state.participants)).toHaveLength(MAX_CONNECTIONS_PER_ROOM);
  });

  it("keeps someone whose old connection closes after they reconnect", () => {
    const again = makeConn("bob");
    enter(again, "Bob");
    connectedTo(room).splice(1, 1);
    room.onClose(bob);
    expect(votesIn(room)).toStrictEqual([
      ["Alice", null],
      ["Bob", null],
    ]);
  });

  function drop(conn: Connection): void {
    const open = connectedTo(room);
    open.splice(open.indexOf(conn), 1);
  }

  function makeClosable(id: string, key?: string): Connection {
    const conn: Connection = Object.assign(makeConn(id, key), {
      close: vi.fn<() => void>(() => {
        drop(conn);
      }),
    });
    return conn;
  }

  function dropAfterFlip(key?: string): void {
    const cara = makeConn("cara", key);
    enter(cara, "Cara");
    send(room, cara, { type: "vote", value: "5" });
    send(room, cara, { type: "reveal" });
    drop(cara);
    room.onClose(cara);
  }

  function caraVote(): string | null | undefined {
    return room.state.participants.cara?.vote;
  }

  describe("someone who drops out after the flip", () => {
    const outsiders: [string, string | undefined][] = [
      ["a stranger using their id", "someone else"],
      ["an older app, which has no key", undefined],
    ];

    it("gets their card back with their own key, and only once", () => {
      dropAfterFlip("secret");
      const back = makeConn("cara", "secret");
      enter(back, "Cara");
      expect(caraVote()).toBe("5");
      send(room, back, { type: "setObserver", isObserver: true });
      send(room, back, { type: "setObserver", isObserver: false });
      drop(back);
      room.onClose(back);
      enter(makeConn("cara", "secret"), "Cara");
      expect(caraVote()).toBeNull();
    });

    it.each(outsiders)("doesn't lose it to %s", (_label, key) => {
      dropAfterFlip("secret");
      const outsider = makeConn("cara", key);
      enter(outsider, "Mallory");
      expect(caraVote()).toBeNull();
      drop(outsider);
      room.onClose(outsider);
      enter(makeConn("cara", "secret"), "Cara");
      expect(caraVote()).toBe("5");
    });

    it("gets no card back on an older app, whose id anyone could use", () => {
      dropAfterFlip();
      enter(makeConn("cara"), "Cara");
      expect(caraVote()).toBeNull();
    });

    it("gets no card back that was still face down when they dropped", () => {
      const cara = makeConn("cara", "secret");
      enter(cara, "Cara");
      send(room, cara, { type: "vote", value: "5" });
      drop(cara);
      room.onClose(cara);
      send(room, alice, { type: "reveal" });
      enter(makeConn("cara", "secret"), "Cara");
      expect(caraVote()).toBeNull();
    });

    it("gets no card from an old connection that closes late", () => {
      const first = makeClosable("cara", "secret");
      const second = makeConn("cara", "secret");
      enter(first, "Cara");
      send(room, first, { type: "vote", value: "5" });
      send(room, first, { type: "reveal" });
      enter(second, "Cara");
      send(room, second, { type: "newRound" });
      send(room, second, { type: "vote", value: "8" });
      send(room, second, { type: "reveal" });
      drop(second);
      room.onClose(second);
      room.onClose(first);
      enter(makeConn("cara", "secret"), "Cara");
      expect(caraVote()).toBe("8");
    });

    it("never has their key sent to anyone", () => {
      dropAfterFlip("secret");
      enter(makeConn("cara", "secret"), "Cara");
      expect(JSON.stringify([...sent(alice), ...sent(bob)])).not.toContain("secret");
    });

    it("gets it back when they were alone and the room was asleep", () => {
      const cara = makeConn("cara", "secret");
      connectedTo(room).length = 0;
      enter(cara, "Cara");
      send(room, cara, { type: "vote", value: "5" });
      send(room, cara, { type: "reveal" });
      vi.advanceTimersByTime(60_000);
      room = sleepAndWake([]);
      room.onClose(cara);
      enter(makeConn("cara", "secret"), "Cara");
      expect(caraVote()).toBe("5");
    });
  });

  it("removes someone who reconnected and then left, though their first connection never closed", () => {
    const dead = makeClosable("cara");
    const again = makeConn("cara");
    enter(dead, "Cara");
    enter(again, "Cara");
    expect(closes(dead)).toStrictEqual([[1000, "Reconnected"]]);
    drop(again);
    room.onClose(again);
    expect(votesIn(room)).toStrictEqual([
      ["Alice", null],
      ["Bob", null],
    ]);
  });

  it("lets someone back into a full room when their old connection never closed", () => {
    const again = makeConn("cara");
    enter(makeClosable("cara"), "Cara");
    for (let i = 3; i < MAX_CONNECTIONS_PER_ROOM; i++) enter(makeConn(`p${i}`), `P${i}`);
    enter(again, "Cara");
    expect(closes(again)).toHaveLength(0);
    expect(Object.keys(room.state.participants)).toHaveLength(MAX_CONNECTIONS_PER_ROOM);
  });

  it("keeps someone's first connection working until their second one joins", () => {
    const second = makeConn("bob");
    enter(second);
    send(room, bob, { type: "vote", value: "3" });
    expect(closes(bob)).toHaveLength(0);
    drop(second);
    room.onClose(second);
    send(room, bob, { type: "vote", value: "5" });
    const everSeen = sent(alice).slice(-2).join("");
    expect(everSeen.match(/"name":"Bob"/gu)).toHaveLength(2);
    expect(votesIn(room)).toStrictEqual([
      ["Alice", null],
      ["Bob", "5"],
    ]);
  });

  it("never shows someone's vote to a second connection that hasn't joined", () => {
    const second = makeConn("bob");
    enter(second);
    send(room, bob, { type: "vote", value: "3" });
    drop(bob);
    room.onClose(bob);
    send(room, alice, { type: "setTopic", topic: "Login page" });
    expect(sent(second)).toStrictEqual([["pong"]]);
    send(room, second, { type: "join", name: "Bob", isObserver: false });
    expect(sent(second).at(-1)?.[0]).toContain('"vote":"3"');
  });

  it("closes someone's first connection at once when it never joined", () => {
    const first = makeClosable("cara");
    enter(first);
    enter(makeConn("cara"));
    expect(closes(first)).toStrictEqual([[1000, "Reconnected"]]);
  });

  it("holds a second connection for everyone in a full room", () => {
    for (let i = 2; i < MAX_CONNECTIONS_PER_ROOM; i++) enter(makeConn(`p${i}`), `P${i}`);
    const seconds = connectedTo(room).map(({ id }) => makeConn(id));
    for (const second of seconds) enter(second);
    expect(seconds.flatMap((second) => closes(second))).toHaveLength(0);
    const extra = makeConn("extra");
    enter(extra);
    expect(closes(extra)).toStrictEqual([[4000, "Room is full"]]);
  });

  const saved = {
    phase: "voting",
    deck: "fibonacci",
    canUndoRound: false,
    lastVote: null,
    position: 0,
    participant: { name: "Alice", isObserver: false, vote: null },
  };

  it.each([
    ["nothing", null],
    ["a string", "voting"],
    ["an old shape", { seat: 1 }],
    ["an unknown phase", { ...saved, phase: "paused" }],
    ["an unknown deck", { ...saved, deck: "emoji" }],
    ["a missing position", { ...saved, position: undefined }],
    ["a non-boolean undo flag", { ...saved, canUndoRound: 1 }],
    ["a last vote outside the deck", { ...saved, lastVote: "XL" }],
    ["a participant that isn't an object", { ...saved, participant: "Alice" }],
    ["a participant without a name", { ...saved, participant: { isObserver: false, vote: null } }],
    ["a vote outside the deck", { ...saved, participant: { ...saved.participant, vote: "XL" } }],
  ])("reconnects a connection that saved %s, and keeps everyone else", (_label, state) => {
    alice.setState(state);
    const woken = sleepAndWake();
    expect(closes(alice)).toStrictEqual([[1011, "Room state lost"]]);
    expect(closes(bob)).toHaveLength(0);
    expect(votesIn(woken)).toStrictEqual([["Bob", null]]);
    expect(() => {
      woken.onClose(alice);
    }).not.toThrow();
    expect(votesIn(woken)).toStrictEqual([["Bob", null]]);
  });

  it("disconnects someone whose state can't be saved, and carries on for the rest", () => {
    reportError.mockReset();
    const tooBig = new Error("attachment too large");
    vi.spyOn(alice, "setState").mockImplementationOnce(() => {
      throw tooBig;
    });
    send(room, bob, { type: "vote", value: "5" });
    expect(reportError).toHaveBeenCalledWith(tooBig, "PokerRoom.save", expect.any(Function));
    expect(closes(alice)).toStrictEqual([[1011, "Server error"]]);
    expect(sent(bob).at(-1)).toStrictEqual(stateOf(room));
    expect(votesIn(sleepAndWake([bob]))).toStrictEqual([["Bob", "5"]]);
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
    room.onMessage(alice, raw);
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
    ["rename without a name", JSON.stringify({ type: "rename" })],
    ["rename with a non-string name", JSON.stringify({ type: "rename", name: 42 })],
    ["setObserver with a non-boolean", JSON.stringify({ type: "setObserver", isObserver: "yes" })],
    ["changeDeck to an unknown deck", JSON.stringify({ type: "changeDeck", deck: "emoji" })],
    ["changeDeck without a deck", JSON.stringify({ type: "changeDeck" })],
    ["setTopic without a topic", JSON.stringify({ type: "setTopic" })],
    ["setTopic with a non-string topic", JSON.stringify({ type: "setTopic", topic: 7 })],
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
        JSON.stringify({ type: "join", name: "Bob", isObserver: false, ...msg }),
      );
    }

    it.each([
      ["an empty name", { name: "" }],
      ["a whitespace-only name", { name: "   " }],
      ["a non-string name", { name: 7 }],
      ["a non-boolean isObserver", { isObserver: "no" }],
    ])("rejects %s", (_label, msg) => {
      const bob = makeConn("bob");
      joinRaw(bob, msg);
      expect(room.state.participants.bob).toBeUndefined();
      expect(sent(alice)).toHaveLength(0);
    });
  });
});

describe("observing", () => {
  let room: PokerRoom;
  let alice: Connection;

  beforeEach(() => {
    room = newRoom();
    alice = makeConn("alice");
    join(room, alice, "Alice");
  });

  it("lets someone join as an observer", () => {
    const bob = makeConn("bob");
    connectedTo(room).push(bob);
    send(room, bob, { type: "join", name: "Bob", isObserver: true });
    expect(room.state.participants.bob!.isObserver).toBe(true);
  });

  it("switches a player to an observer and tells the room", () => {
    send(room, alice, { type: "setObserver", isObserver: true });
    expect(room.state.participants.alice!.isObserver).toBe(true);
    expect(String(sent(alice).at(-1))).toContain('"isObserver":true');
  });

  it("wakes with an observer from a copy saved without a round name", () => {
    const woken = newRoom();
    const conn = makeConn("alice");
    conn.setState({
      phase: "voting",
      deck: "fibonacci",
      canUndoRound: false,
      lastVote: null,
      position: 0,
      participant: { name: "Alice", vote: null, isObserver: true },
    });
    connectedTo(woken).push(conn);
    woken.onStart();
    expect(woken.state.participants.alice!.isObserver).toBe(true);
    expect(woken.state.topic).toBe("");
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
