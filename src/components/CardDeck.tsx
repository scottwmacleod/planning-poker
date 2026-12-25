import { DECK_LABELS, DECKS } from "../../lib/types";
import type { Deck } from "../../lib/types";
import { useCardKeys } from "../cardKeys";
import { segmentClass, Toggle, ToggleGroup } from "./ui";

interface CardDeckProps {
  deck: Deck;
  selectedCard: string | null;
  onVote: (value: string) => void;
  onUnvote: () => void;
  onChangeDeck: (deck: Deck) => void;
}

const DECK_NAMES: Deck[] = ["fibonacci", "tshirt"];

export default function CardDeck({
  deck,
  selectedCard,
  onVote,
  onUnvote,
  onChangeDeck,
}: CardDeckProps) {
  const cards = DECKS[deck];
  useCardKeys(cards, onVote);

  return (
    <div className="flex flex-col items-center gap-space-4 sm:gap-space-5 w-full">
      <ToggleGroup
        aria-label="Card deck"
        value={[deck]}
        onValueChange={([d]) => d && onChangeDeck(d)}
        deselectable={false}
        className="flex"
      >
        {DECK_NAMES.map((d) => (
          <Toggle key={d} value={d} className={segmentClass(deck === d)}>
            {DECK_LABELS[d]}
          </Toggle>
        ))}
      </ToggleGroup>

      <ToggleGroup
        aria-label="Cards"
        value={selectedCard === null ? [] : [selectedCard]}
        onValueChange={([val]) => {
          if (val === undefined) onUnvote();
          else onVote(val);
        }}
        className="flex flex-wrap justify-center gap-space-2 sm:gap-space-3 px-space-2"
      >
        {cards.map((card) => {
          const isSelected = selectedCard === card;
          return (
            <Toggle
              key={card}
              value={card}
              className={`focus-ring press relative w-12 h-18 sm:w-16 sm:h-24 sm-piece font-mono font-semibold tabular-nums text-base sm:text-2xl select-none touch-manipulation ${
                isSelected
                  ? "border-signal-ink inset-ring inset-ring-signal-ink bg-signal-ink/10 text-signal-ink"
                  : "text-ink hover:bg-ink/5"
              }`}
            >
              {isSelected && (
                <span
                  aria-hidden="true"
                  className="absolute top-space-1 left-space-2 text-xs leading-none"
                >
                  +
                </span>
              )}
              {card}
            </Toggle>
          );
        })}
      </ToggleGroup>
      {selectedCard !== null && (
        <p className="text-sm text-ink-muted">
          <span aria-hidden="true" className="text-signal-ink">
            +{" "}
          </span>
          You voted {selectedCard}. Tap it again to take it back.
        </p>
      )}
    </div>
  );
}
