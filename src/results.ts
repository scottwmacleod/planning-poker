import { cardsOf } from "../lib/cards";
import { players } from "../lib/room";
import type { Deck, Participant } from "../lib/types";

export type Outlier = "high" | "low";

export interface RoundResults {
  cards: { participant: Participant; outlier: Outlier | null }[];
  distribution: { card: string; count: number }[];
  top: number;
  mostCommon: string[];
  range: { low: string; high: string } | null;
  voted: number;
}

const CANT_ESTIMATE = "?";

function outlierOf(vote: string | null, low: number, high: number): Outlier | null {
  if (vote === null || low === high) return null;
  const value = Number(vote);
  if (value === high) return "high";
  if (value === low) return "low";
  return null;
}

export function summariseRound(
  participants: Record<string, Participant>,
  deck: Deck,
): RoundResults {
  const deckCards = cardsOf(deck);
  const notInDeck = deckCards.length;
  const noVote = notInDeck + 1;
  const rank = (card: string | null) => {
    if (card === null) return noVote;
    const index = deckCards.indexOf(card);
    return index === -1 ? notInDeck : index;
  };

  const buckets = Array.from({ length: noVote + 1 }, (): Participant[] => []);
  for (const p of players({ participants })) buckets[rank(p.vote)]?.push(p);
  const sorted = buckets.flat();
  const votes = sorted.flatMap((p) => (p.vote === null ? [] : [p.vote]));

  const numericVotes = votes.map(Number).filter((n) => !Number.isNaN(n));
  const low = Math.min(...numericVotes);
  const high = Math.max(...numericVotes);

  const counts = new Map<string, number>();
  for (const vote of votes) counts.set(vote, (counts.get(vote) ?? 0) + 1);
  const distribution = [...counts].map(([card, count]) => ({ card, count }));
  const top = Math.max(0, ...counts.values());

  const ranged = distribution.filter((d) => d.card !== CANT_ESTIMATE && rank(d.card) < notInDeck);
  const first = ranged.at(0);
  const last = ranged.at(-1);

  return {
    cards: sorted.map((participant) => ({
      participant,
      outlier: outlierOf(participant.vote, low, high),
    })),
    distribution,
    top,
    mostCommon: distribution.filter((d) => d.count === top).map((d) => d.card),
    range: first === undefined || last === undefined ? null : { low: first.card, high: last.card },
    voted: votes.length,
  };
}
