import type { ReactElement } from "react";
import { useEffect, useId, useRef, useState } from "react";

import { applyMessage, players, votedCount } from "../../lib/room";
import { DECK_LABELS, DECKS } from "../../lib/types";
import type { ClientMessage, Deck, Participant, RoomState } from "../../lib/types";
import { useCardKeys, useKey } from "../cardKeys";
import CardDeck from "./CardDeck";
import { Button } from "./ui";

interface VotingPanelProps {
  room: RoomState;
  self: Participant | undefined;
  reconnecting: boolean;
  send: (...messages: ClientMessage[]) => void;
}

const MAX_NAMED_THINKERS = 3;

const CONFIRM_BOX =
  "flex flex-col items-center gap-space-3 rounded-2 border border-ink-muted bg-ink/5 p-space-4 text-center";

function stillThinking(others: string[], includesYou: boolean): string {
  const count = others.length + (includesYou ? 1 : 0);
  if (count > MAX_NAMED_THINKERS) return `${count} people haven’t voted yet.`;
  const names = includesYou ? [...others, "you"] : others;
  const last = names.at(-1) ?? "";
  const listed = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${last}` : last;
  const verb = names.length === 1 && !includesYou ? "hasn’t" : "haven’t";
  const sentence = `${listed} ${verb} voted yet.`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

export function VotingPanel({ room, self, reconnecting, send }: VotingPanelProps): ReactElement {
  const [pendingDeck, setPendingDeck] = useState<Deck | null>(null);
  const [confirmingFlip, setConfirmingFlip] = useState(false);
  const playerCount = players(room).length;
  const voted = votedCount(room);
  const thinking = players(room).filter((p) => p.vote === null);
  const othersThinking = thinking.filter((p) => p.id !== self?.id).map((p) => p.name);
  const youAreThinking = thinking.some((p) => p.id === self?.id);
  const asking = confirmingFlip && thinking.length > 0;
  const questionId = useId();
  const keepWaitingButton = useRef<HTMLButtonElement>(null);
  const flipButton = useRef<HTMLButtonElement>(null);

  function vote(value: string) {
    send({ type: "vote", value });
  }

  const cardKeys = useCardKeys({
    cards: DECKS[room.deck],
    round: room.round,
    alone: Object.keys(room.participants).length === 1,
    enabled: self?.isObserver === false,
    onPick: vote,
  });
  const pendingCard = reconnecting ? null : cardKeys.pending;

  useEffect(() => {
    if (asking) keepWaitingButton.current?.focus();
  }, [asking]);

  function changeDeck(deck: Deck) {
    cardKeys.drop();
    send({ type: "changeDeck", deck });
  }

  function takePendingVote(): ClientMessage[] {
    const value = cardKeys.take();
    return value === null ? [] : [{ type: "vote", value }];
  }

  function reveal(pendingVote: ClientMessage[]) {
    setConfirmingFlip(false);
    send(...pendingVote, { type: "reveal" });
  }

  function keepWaiting() {
    setConfirmingFlip(false);
    flipButton.current?.focus();
  }

  function flip() {
    const pendingVote = takePendingVote();
    let next = room;
    for (const message of pendingVote) next = applyMessage(next, self?.id ?? "", message);
    if (votedCount(next) === 0) {
      setConfirmingFlip(false);
      return;
    }
    if (asking || votedCount(next) === playerCount) {
      reveal(pendingVote);
    } else {
      send(...pendingVote);
      setConfirmingFlip(true);
    }
  }
  useKey("f", flip);
  useKey("escape", () => {
    if (asking) keepWaiting();
    else cardKeys.drop();
  });

  return (
    <>
      <div className="text-center">
        <p aria-live="polite" className="text-ink-muted text-sm">
          {room.phase === "countdown" ? (
            "Everyone’s voted, flipping now…"
          ) : (
            <span>
              <span className="text-ink">{voted}</span> <span>{`of ${playerCount} voted`}</span>
            </span>
          )}
        </p>
        <p
          aria-hidden="true"
          className="mt-space-1 flex justify-center gap-space-3 text-xs text-ink-muted"
        >
          <span>
            <span className="text-ink-muted">~</span> <span>Thinking</span>
          </span>
          <span>
            <span className="text-signal-ink">+</span> <span>Voted</span>
          </span>
          <span>
            · <span>Observing</span>
          </span>
        </p>
        {self?.isObserver === true && (
          <p className="text-ink-muted text-sm mt-space-1">Observing</p>
        )}
      </div>

      {self?.isObserver === false && (
        <CardDeck
          deck={room.deck}
          selectedCard={pendingCard ?? self.vote}
          votedCard={self.vote}
          onVote={(val) => {
            cardKeys.drop();
            vote(val);
          }}
          onUnvote={() => {
            cardKeys.drop();
            if (self.vote !== null) send({ type: "unvote" });
          }}
          onChangeDeck={(deck) => {
            if (voted === 0) changeDeck(deck);
            else setPendingDeck(deck);
          }}
        />
      )}

      {pendingDeck !== null && pendingDeck !== room.deck && (
        <fieldset className={CONFIRM_BOX}>
          <legend className="sr-only">Confirm deck change</legend>
          <p className="text-sm text-ink">
            {`Switch to ${DECK_LABELS[pendingDeck]}? This clears ${voted} ${voted === 1 ? "vote" : "votes"}.`}
          </p>
          <div className="flex gap-space-2">
            <Button
              onClick={() => {
                changeDeck(pendingDeck);
                setPendingDeck(null);
              }}
            >
              Switch deck
            </Button>
            <Button
              onClick={() => {
                setPendingDeck(null);
              }}
            >
              {`Keep ${DECK_LABELS[room.deck]}`}
            </Button>
          </div>
        </fieldset>
      )}

      {asking && (
        <fieldset className={CONFIRM_BOX}>
          <legend className="sr-only">Confirm flip</legend>
          <p id={questionId} className="text-sm text-ink">
            {`Flip now? ${stillThinking(othersThinking, youAreThinking)}`}
          </p>
          <div className="flex gap-space-2">
            <Button aria-describedby={questionId} aria-keyshortcuts="F" onClick={flip}>
              Flip anyway
            </Button>
            <Button
              ref={keepWaitingButton}
              aria-describedby={questionId}
              aria-keyshortcuts="Escape"
              onClick={keepWaiting}
            >
              Keep waiting
            </Button>
          </div>
        </fieldset>
      )}

      <Button
        ref={flipButton}
        variant={voted > 0 ? "primary" : "outline"}
        size="md"
        disabled={voted === 0}
        aria-keyshortcuts="F"
        onClick={flip}
      >
        Flip cards
        <kbd aria-hidden="true" className="ml-space-2 font-mono text-xs max-sm:hidden">
          F
        </kbd>
      </Button>

      {room.lastRound !== null && (
        <Button
          onClick={({ detail: clicksInARow }) => {
            if (clicksInARow > 1) return;
            cardKeys.drop();
            send({ type: "restoreRound" });
          }}
        >
          Undo new round
        </Button>
      )}
    </>
  );
}
