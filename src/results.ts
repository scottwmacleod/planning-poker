import { cardsOf } from "../lib/cards";
import { players } from "../lib/room";
import type { Deck, Participant } from "../lib/types";

export type Outlier = "high" | "low";

export interface RoundResults {
  cards: { participant: Participant; outlier: Outlier | null }[];
  distribution: { card: string; count: number }[];
  mostCommon: string[];
  range: { low: string; high: string } | null;
  voted: number;
}

const CANT_ESTIMATE = "?";

function outlierOf(vote: string | null, numericVotes: number[]): Outlier | null {
  if (vote === null || numericVotes.length < 2) return null;
  const value = Number(vote);
  const low = Math.min(...numericVotes);
  const high = Math.max(...numericVotes);
  if (Number.isNaN(value) || low === high) return null;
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

  const everyone = players({ participants });
  const sorted: Participant[] = [];
  for (let r = 0; r <= noVote; r += 1) sorted.push(...everyone.filter((p) => rank(p.vote) === r));
  const votes = sorted.flatMap((p) => (p.vote === null ? [] : [p.vote]));
  const numericVotes = votes.map(Number).filter((n) => !Number.isNaN(n));

  const counts = new Map<string, number>();
  for (const vote of votes) counts.set(vote, (counts.get(vote) ?? 0) + 1);
  const distribution = [...counts].map(([card, count]) => ({ card, count }));
  const top = Math.max(0, ...counts.values());

  const ranged = votes.filter((v) => v !== CANT_ESTIMATE && rank(v) < notInDeck);
  const low = ranged.at(0);
  const high = ranged.at(-1);

  return {
    cards: sorted.map((participant) => ({
      participant,
      outlier: outlierOf(participant.vote, numericVotes),
    })),
    distribution,
    mostCommon: distribution.filter((d) => d.count === top).map((d) => d.card),
    range: low === undefined || high === undefined ? null : { low, high },
    voted: votes.length,
  };
}
