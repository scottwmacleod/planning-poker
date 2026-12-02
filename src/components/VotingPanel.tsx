import type { ReactElement } from "react";
import { useState } from "react";

import { players, votedCount } from "../../lib/room";
import type { ClientMessage, Deck, Participant, RoomState } from "../../lib/types";
import { useKey } from "../cardKeys";
import CardDeck from "./CardDeck";
import { Button } from "./ui";

interface VotingPanelProps {
  room: RoomState;
  self: Participant | undefined;
  send: (message: ClientMessage) => void;
}

const DECK_LABELS: Record<Deck, string> = { fibonacci: "Fibonacci", tshirt: "T-shirt" };

const MAX_NAMED_THINKERS = 3;

const CONFIRM_BOX =
  "flex flex-col items-center gap-space-3 rounded-2 border border-wip bg-wip-tint p-space-4 text-center";

function stillThinking(names: string[]): string {
  if (names.length > MAX_NAMED_THINKERS) return `${names.length} people haven't voted yet.`;
  const last = names.at(-1) ?? "";
  const listed = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${last}` : last;
  return `${listed} ${names.length === 1 ? "hasn't" : "haven't"} voted yet.`;
}

export function VotingPanel({ room, self, send }: VotingPanelProps): ReactElement {
  const [pendingDeck, setPendingDeck] = useState<Deck | null>(null);
  const [confirmingFlip, setConfirmingFlip] = useState(false);
  const playerCount = players(room).length;
  const voted = votedCount(room);
  const thinking =
    room.phase === "voting"
      ? players(room)
          .filter((p) => p.vote === null)
          .map((p) => p.name)
      : [];

  function flip() {
    if (thinking.length > 0) setConfirmingFlip(true);
    else send({ type: "reveal" });
  }
  useKey("f", flip);

  return (
    <>
      <div className="text-center">
        <p aria-live="polite" className="text-ink-muted text-sm">
          {room.phase === "countdown" ? (
            "Everyone’s voted, flipping now…"
          ) : (
            <>
              <span className="text-ink">{voted}</span> of {playerCount} voted
            </>
          )}
        </p>
        <p aria-hidden="true" className="mt-1 flex justify-center gap-3 text-xs text-ink-muted">
          <span>
            <span className="text-wip">~</span> <span>Thinking</span>
          </span>
          <span>
            <span className="text-signal-ink">+</span> <span>Voted</span>
          </span>
          <span>
            · <span>Observing</span>
          </span>
        </p>
        {self?.isSpectator === true && <p className="text-ink-muted text-sm mt-1">Observing</p>}
      </div>

      {self?.isSpectator === false && (
        <CardDeck
          deck={room.deck}
          selectedCard={self.vote}
          onVote={(val) => {
            send({ type: "vote", value: val });
          }}
          onUnvote={() => {
            send({ type: "unvote" });
          }}
          onChangeDeck={(deck) => {
            if (voted === 0) send({ type: "changeDeck", deck });
            else setPendingDeck(deck);
          }}
          disabled={false}
        />
      )}

      {pendingDeck !== null && pendingDeck !== room.deck && (
        <fieldset className={CONFIRM_BOX}>
          <legend className="sr-only">Confirm deck change</legend>
          <p className="text-sm text-ink">
            Switch to {DECK_LABELS[pendingDeck]}? This clears {voted}{" "}
            {voted === 1 ? "vote" : "votes"}.
          </p>
          <div className="flex gap-space-2">
            <Button
              onClick={() => {
                send({ type: "changeDeck", deck: pendingDeck });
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
              Keep {DECK_LABELS[room.deck]}
            </Button>
          </div>
        </fieldset>
      )}

      {confirmingFlip && thinking.length > 0 && (
        <fieldset className={CONFIRM_BOX}>
          <legend className="sr-only">Confirm flip</legend>
          <p className="text-sm text-ink">Flip now? {stillThinking(thinking)}</p>
          <div className="flex gap-space-2">
            <Button
              onClick={() => {
                setConfirmingFlip(false);
                send({ type: "reveal" });
              }}
            >
              Flip anyway
            </Button>
            <Button
              onClick={() => {
                setConfirmingFlip(false);
              }}
            >
              Keep waiting
            </Button>
          </div>
        </fieldset>
      )}

      <Button
        variant={voted > 0 ? "signal" : "outline"}
        size="md"
        className="press min-h-11"
        aria-keyshortcuts="F"
        onClick={flip}
      >
        Flip cards
        <kbd aria-hidden="true" className="ml-2 font-mono text-xs max-sm:hidden">
          F
        </kbd>
      </Button>

      {room.lastRound !== null && voted === 0 && (
        <Button
          onClick={() => {
            send({ type: "restoreRound" });
          }}
        >
          Undo new round
        </Button>
      )}
    </>
  );
}
