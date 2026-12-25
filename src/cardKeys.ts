import { useEffect, useEffectEvent, useRef, useState } from "react";

import { UNNUMBERED_ROUND } from "../lib/room";

const TYPING_GAP_MS = 600;

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

interface Typed {
  text: string;
  card: string | null;
  round: number;
}

export interface CardKeys {
  pending: string | null;
  take: () => string | null;
  drop: () => void;
}

export function useCardKeys({
  cards,
  round,
  alone,
  enabled,
  onPick,
}: {
  cards: string[];
  round: number;
  alone: boolean;
  enabled: boolean;
  onPick: (card: string) => void;
}): CardKeys {
  const [typed, setTyped] = useState<Typed | null>(null);
  const latest = useRef<Typed | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function inThisRound(held: Typed | null): Typed | null {
    const joinedSince = held?.round === UNNUMBERED_ROUND && alone;
    return held?.round === round || joinedSince ? held : null;
  }

  function hold(next: Typed | null) {
    latest.current = next;
    setTyped(next);
  }

  function drop() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    hold(null);
  }

  function take(): string | null {
    const card = inThisRound(latest.current)?.card ?? null;
    drop();
    return card;
  }

  const settle = useEffectEvent(() => {
    const card = take();
    if (card !== null) onPick(card);
  });

  const stop = useEffectEvent(drop);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const ignored =
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.repeat ||
      isTypingTarget(event.target);
    if (ignored) return;
    const key = event.key.toLowerCase();
    if (key.length !== 1) return;
    const startsWith = (text: string) => cards.filter((c) => c.toLowerCase().startsWith(text));
    const held = inThisRound(latest.current);
    const grown = (held?.text ?? "") + key;
    const text = startsWith(grown).length > 0 ? grown : key;
    const matches = startsWith(text);
    if (matches.length === 0) {
      if (held) hold({ ...held, text: "" });
      return;
    }
    drop();
    const card = matches.find((c) => c.length === text.length) ?? null;
    if (card !== null && matches.length === 1) {
      onPick(card);
      return;
    }
    hold({ text, card, round });
    timer.current = setTimeout(settle, TYPING_GAP_MS);
  });

  useEffect(() => {
    if (enabled) globalThis.addEventListener("keydown", onKey);
    return () => {
      globalThis.removeEventListener("keydown", onKey);
      stop();
    };
  }, [enabled]);

  return { pending: inThisRound(typed)?.card ?? null, take, drop };
}

export function useKey(key: string, onPress: () => void): void {
  const press = useEffectEvent(onPress);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const ignored =
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.repeat ||
        isTypingTarget(event.target);
      if (ignored || event.key.toLowerCase() !== key) return;
      event.preventDefault();
      press();
    }

    globalThis.addEventListener("keydown", onKey);
    return () => {
      globalThis.removeEventListener("keydown", onKey);
    };
  }, [key]);
}
