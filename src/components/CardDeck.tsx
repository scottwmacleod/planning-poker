import { useMemo } from "react";

import { DECKS, type Deck } from "../../lib/types";
import { useCardKeys } from "../cardKeys";
import { segmentClass, Toggle, ToggleGroup } from "./ui";

interface CardDeckProps {
  deck: Deck;
  selectedCard: string | null;
  onVote: (value: string) => void;
  onUnvote: () => void;
  onChangeDeck: (deck: Deck) => void;
  disabled: boolean;
}

const DECK_BUTTONS: { deck: Deck; label: string }[] = [
  { deck: "fibonacci", label: "Fibonacci" },
  { deck: "tshirt", label: "T-shirt" },
];

export default function CardDeck({
  deck,
  selectedCard,
  onVote,
  onUnvote,
  onChangeDeck,
  disabled,
}: CardDeckProps) {
  const cards = DECKS[deck];
  const values = useMemo(() => DECKS[deck].map(String), [deck]);
  useCardKeys(values, onVote, !disabled);

  return (
    <div className="flex flex-col items-center gap-4 sm:gap-6 w-full">
      <ToggleGroup
        aria-label="Card deck"
        value={[deck]}
        onValueChange={([d]) => d && onChangeDeck(d)}
        deselectable={false}
        className="flex"
      >
        {DECK_BUTTONS.map(({ deck: d, label }) => (
          <Toggle key={d} value={d} className={segmentClass(deck === d)}>
            {label}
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
        disabled={disabled}
        className="flex flex-wrap justify-center gap-2 sm:gap-3 px-2"
      >
        {cards.map((card) => {
          const val = String(card);
          const isSelected = selectedCard === val;
          return (
            <Toggle
              key={val}
              value={val}
              className={`focus-ring press relative w-12 h-18 sm:w-16 sm:h-24 sm-piece font-mono font-semibold tabular-nums text-lg sm:text-(length:--poker-text-card) select-none touch-manipulation data-disabled:opacity-40 data-disabled:cursor-not-allowed ${
                isSelected
                  ? "border-signal-ink inset-ring inset-ring-signal-ink bg-signal-tint text-signal-ink"
                  : "text-ink hover:bg-surface-hover"
              }`}
            >
              {isSelected && (
                <span aria-hidden="true" className="absolute top-1 left-1.5 text-xs leading-none">
                  +
                </span>
              )}
              {val}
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
