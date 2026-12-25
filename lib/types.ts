export type Deck = "fibonacci" | "tshirt";

export const DECKS: Record<Deck, string[]> = {
  fibonacci: ["1", "2", "3", "5", "8", "13", "21", "?"],
  tshirt: ["XS", "S", "M", "L", "XL", "XXL", "?"],
};

export const DECK_LABELS: Record<Deck, string> = { fibonacci: "Fibonacci", tshirt: "T-shirt" };

export type Participant = {
  id: string;
  name: string;
  isObserver: boolean;
  vote: string | null;
};

export type Phase = "voting" | "countdown" | "revealed";

export const AUTO_REVEAL_DELAY_MS = 2000;

export const HIDDEN_VOTE = "hidden";

export type RoomState = {
  participants: Record<string, Participant>;
  phase: Phase;
  deck: Deck;
  lastRound: Record<string, string> | null;
  topic: string;
  round: number;
};

export type ClientMessage = { round?: number } & (
  | { type: "join"; name: string; isObserver: boolean }
  | { type: "vote"; value: string }
  | { type: "unvote" }
  | { type: "rename"; name: string }
  | { type: "setObserver"; isObserver: boolean }
  | { type: "reveal" }
  | { type: "newRound" }
  | { type: "restoreRound" }
  | { type: "changeDeck"; deck: Deck }
  | { type: "setTopic"; topic: string }
);

export type ServerMessage = { type: "state" } & RoomState;

export const ROOM_FULL_CODE = 4000;

export const MAX_CONNECTIONS_PER_ROOM = 50;

export const MAX_MESSAGES_PER_SECOND = 20;

export const MAX_MESSAGE_LENGTH = 1024;

export const PING = "ping";

export const PONG = "pong";

export const POSTHOG_TOKEN = "phc_rKDLfEFrPFjYd4botU7tS9oy4MsNPHbjwsGqTSr4GLB5";
