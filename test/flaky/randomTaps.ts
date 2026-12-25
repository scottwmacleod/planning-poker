import { applyMessage, leave } from "../../lib/room";
import { HIDDEN_VOTE } from "../../lib/types";
import type { ClientMessage, RoomState } from "../../lib/types";
import { numbers } from "./clock";
import {
  after,
  FIBONACCI,
  Line,
  ME,
  NEW_ROUND,
  OBSERVE,
  PLAY,
  REVEAL,
  roomWith,
  T_SHIRT,
  UNDO,
  UNVOTE,
  vote,
} from "./tapLine";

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
  (room) => applyMessage(room, "bob", { type: "setTopic", topic: "Bob's" }),
  (room) => (room.phase === "countdown" ? { ...room, phase: "revealed" } : room),
];

const ROUND_TAPS = [NEW_ROUND, NEW_ROUND, UNDO, T_SHIRT, FIBONACCI];
const OWN_TAPS: ((pick: (below: number) => number) => ClientMessage)[] = [
  (pick) => vote(CARDS[pick(4)] ?? "1"),
  (pick) => vote(CARDS[pick(4)] ?? "1"),
  () => UNVOTE,
  (pick) => ROUND_TAPS[pick(ROUND_TAPS.length)] ?? NEW_ROUND,
  (pick) => ROUND_TAPS[pick(ROUND_TAPS.length)] ?? NEW_ROUND,
  () => OBSERVE,
  () => PLAY,
  (pick) => ({ type: "rename", name: `me ${pick(3)}` }),
  (pick) => ({ type: "setTopic", topic: `Ticket ${pick(3)}` }),
  () => REVEAL,
];

function teammatesVotes(room: RoomState): string[] {
  return Object.values(room.participants).flatMap(({ id, vote: value }) =>
    id === ME || value === null ? [] : [`${id} ${value}`],
  );
}

function showsHiddenVotes(screen: RoomState, flipped: Set<string>[]): boolean {
  const votes = teammatesVotes(screen);
  return screen.phase === "revealed"
    ? votes.length > 0 && !flipped.some((table) => votes.every((seen) => table.has(seen)))
    : votes.some((seen) => !seen.endsWith(` ${HIDDEN_VOTE}`));
}

export function playWithTeammates(line: Line, seed: number): RoomState[] {
  const pick = numbers(seed);
  const flipped: Set<string>[] = [];
  const wrong: RoomState[] = [];
  function step(): void {
    const roll = pick(10);
    if (roll < 3) line.tap(OWN_TAPS[pick(OWN_TAPS.length)]?.(pick) ?? UNVOTE);
    else if (roll < 6) line.serverReads();
    else if (roll < 8) line.browserReads();
    else line.change(TEAMMATES[pick(TEAMMATES.length)]?.(line.server, pick) ?? line.server);
  }
  for (let count = 0; count < 80; count += 1) {
    step();
    if (line.server.phase === "revealed") flipped.push(new Set(teammatesVotes(line.server)));
    if (showsHiddenVotes(line.screen, flipped)) wrong.push(line.screen);
  }
  line.settle();
  return wrong;
}

export function screensChangedByAnswers(seed: number): [RoomState, RoomState][] {
  const pick = numbers(seed);
  const line = new Line(after(roomWith(ME, "bob"), [ME, vote("5")], [ME, REVEAL]));
  const changed: [RoomState, RoomState][] = [];
  const shownAtOnce = OWN_TAPS.slice(0, -1);
  for (let count = 0; count < 40; count += 1) {
    if (pick(3) === 0) line.tap(shownAtOnce[pick(shownAtOnce.length)]?.(pick) ?? UNVOTE);
    const before = line.screen;
    if (pick(2) === 0) line.serverReads();
    else line.browserReads();
    if (JSON.stringify(line.screen) !== JSON.stringify(before)) changed.push([before, line.screen]);
  }
  return changed;
}
