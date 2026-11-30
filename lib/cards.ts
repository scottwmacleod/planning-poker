import { DECKS } from "./types";

export function isCard(deck: keyof typeof DECKS, value: string): boolean {
  return DECKS[deck].map(String).includes(value);
}
