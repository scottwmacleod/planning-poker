import type { Deck, Participant } from "../../lib/types";
import { useKey } from "../cardKeys";
import type { CssVars } from "../cssVars";
import { summariseRound } from "../results";
import { Button } from "./ui";

interface VoteResultsProps {
  participants: Record<string, Participant>;
  deck: Deck;
  onNewRound: () => void;
}

const MIN_VOTES_FOR_BARS = 4;

export default function VoteResults({ participants, deck, onNewRound }: VoteResultsProps) {
  const { cards, distribution, top, mostCommon, range, voted } = summariseRound(participants, deck);
  const winner = mostCommon.length === 1 ? mostCommon[0] : null;
  const headline =
    winner !== undefined && winner !== null
      ? `Result: ${winner}`
      : mostCommon.length > 1
        ? `Split: ${mostCommon.join(" vs ")}`
        : "No votes";
  const facts = [range && `Range ${range.low}–${range.high}`, `${voted} of ${cards.length} voted`]
    .filter(Boolean)
    .join(" · ");
  const showBars = voted >= MIN_VOTES_FOR_BARS;
  useKey("n", onNewRound);

  return (
    <div className="flex flex-col items-center gap-space-5">
      <div className="flex flex-col items-center gap-space-1">
        <h2 className="font-sans text-2xl font-semibold sm:text-4xl text-ink">{headline}</h2>
        <p className="text-sm text-ink-muted">{facts}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-space-3">
        {cards.map(({ participant: p, outlier: direction }, i) => {
          const label =
            p.vote === null
              ? `${p.name}: no vote`
              : direction
                ? `${p.name}: ${p.vote}, outlier ${direction}`
                : `${p.name}: ${p.vote}`;
          const face =
            p.vote === null
              ? "border border-dashed border-ink-muted/75 text-ink-muted"
              : direction
                ? "border-2 border-ink-muted bg-ink/5 text-ink-muted"
                : "text-ink";
          const deal: CssVars = { "--i": i };
          return (
            <div key={p.id} className="flex flex-col items-center gap-space-1">
              <div
                role="img"
                aria-label={label}
                style={deal}
                className={`deal-in sm-piece w-16 h-24 flex items-center justify-center font-mono text-2xl font-semibold tabular-nums ${face}`}
              >
                <span aria-hidden="true">{p.vote ?? "−"}</span>
              </div>
              {direction && (
                <span className="text-xs text-ink-muted">
                  {direction === "high" ? "↑ High" : "↓ Low"}
                </span>
              )}
              <span className="text-xs text-ink-muted truncate max-w-16 text-center">{p.name}</span>
            </div>
          );
        })}
      </div>

      {showBars && (
        <ul className="flex flex-col gap-space-1 w-full max-w-xs text-sm">
          {distribution.map(({ card: v, count: c }, i) => {
            const isWinner = v === winner;
            const bar: CssVars = { "--bar": `${(c / top) * 100}%`, "--n": cards.length + i };
            return (
              <li key={v} className="flex items-center gap-space-3">
                <span className="w-8 text-right font-mono text-ink">{v}</span>
                <span aria-hidden="true" className="flex-1 h-2 bg-line">
                  <span
                    className={`bar-grow block h-full w-(--bar) ${isWinner ? "bg-signal-ink" : "bg-ink-muted"}`}
                    style={bar}
                  />
                </span>
                <span
                  className={`w-8 font-mono ${isWinner ? "text-signal-ink" : "text-ink-muted"}`}
                >
                  {`×${c}`}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <Button
        variant="primary"
        size="md"
        aria-keyshortcuts="N"
        onClick={({ detail: clicksInARow }) => {
          if (clicksInARow <= 1) onNewRound();
        }}
      >
        New round
        <kbd aria-hidden="true" className="ml-space-2 font-mono text-xs max-sm:hidden">
          N
        </kbd>
      </Button>
    </div>
  );
}
