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

const MIN_VOTERS_FOR_OUTLIERS = 3;
const OUTLIER_DISTANCE = 2;

function clearMode(ranks: number[]): number | null {
  if (ranks.length < MIN_VOTERS_FOR_OUTLIERS) return null;
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const top = Math.max(...counts.values());
  const modes = [...counts].filter(([, c]) => c === top).map(([r]) => r);
  return modes.length === 1 ? (modes[0] ?? null) : null;
}

function outlierOf(rank: number, mode: number | null): Outlier | null {
  if (mode === null) return null;
  if (rank - mode >= OUTLIER_DISTANCE) return "high";
  if (mode - rank >= OUTLIER_DISTANCE) return "low";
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

  const isRanked = (card: string | null): card is string =>
    card !== null && card !== CANT_ESTIMATE && rank(card) < notInDeck;
  const mode = clearMode(votes.filter((v) => isRanked(v)).map((v) => rank(v)));

  const counts = new Map<string, number>();
  for (const vote of votes) counts.set(vote, (counts.get(vote) ?? 0) + 1);
  const distribution = [...counts].map(([card, count]) => ({ card, count }));
  const top = Math.max(0, ...counts.values());

  const ranged = distribution.filter((d) => isRanked(d.card));
  const first = ranged.at(0);
  const last = ranged.at(-1);

  return {
    cards: sorted.map((participant) => ({
      participant,
      outlier: isRanked(participant.vote) ? outlierOf(rank(participant.vote), mode) : null,
    })),
    distribution,
    top,
    mostCommon: distribution.filter((d) => d.count === top).map((d) => d.card),
    range: first === undefined || last === undefined ? null : { low: first.card, high: last.card },
    voted: votes.length,
  };
}
