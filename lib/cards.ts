import { DECKS } from "./types";

export function isDeck(value: unknown): value is keyof typeof DECKS {
  return typeof value === "string" && Object.hasOwn(DECKS, value);
}

export function cardsOf(deck: keyof typeof DECKS): string[] {
  return DECKS[deck].map(String);
}

export function isCard(deck: keyof typeof DECKS, value: string): boolean {
  return cardsOf(deck).includes(value);
}
