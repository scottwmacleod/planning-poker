import { useEffect, useEffectEvent, useRef } from "react";

const TYPING_GAP_MS = 600;

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

export function useCardKeys(
  cards: string[],
  onPick: (card: string) => void,
  enabled: boolean,
): void {
  const typed = useRef("");
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pick = useEffectEvent(onPick);

  useEffect(() => {
    const lower = cards.map((card) => card.toLowerCase());

    function settle() {
      if (pending.current !== null) clearTimeout(pending.current);
      pending.current = null;
      const index = lower.indexOf(typed.current);
      typed.current = "";
      if (index !== -1) pick(cards[index] ?? "");
    }

    function onKey(event: KeyboardEvent) {
      const ignored =
        event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target);
      if (!enabled || ignored) return;
      const key = event.key.toLowerCase();
      if (key.length !== 1) return;
      const startsAny = (text: string) => lower.some((card) => card.startsWith(text));
      const next = startsAny(typed.current + key) ? typed.current + key : key;
      if (!startsAny(next)) {
        typed.current = "";
        return;
      }
      typed.current = next;
      if (pending.current !== null) clearTimeout(pending.current);
      const longer = lower.some((card) => card !== next && card.startsWith(next));
      if (longer) pending.current = setTimeout(settle, TYPING_GAP_MS);
      else settle();
    }

    globalThis.addEventListener("keydown", onKey);
    return () => {
      globalThis.removeEventListener("keydown", onKey);
      if (pending.current !== null) clearTimeout(pending.current);
      typed.current = "";
    };
  }, [cards, enabled]);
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
