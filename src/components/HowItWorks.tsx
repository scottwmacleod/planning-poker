import type { ReactElement } from "react";

import { AUTO_REVEAL_DELAY_MS } from "../../lib/types";

const STEPS = [
  "Share the room link with your team.",
  "Everyone picks a card in secret. Observers watch without voting.",
  `Flip the cards, or wait: they flip on their own ${AUTO_REVEAL_DELAY_MS / 1000} seconds after the last vote.`,
  "Talk through the high and low cards, then start a new round.",
];

const SHORTCUTS: [string, string][] = [
  ["5, M, ?", "Type a card to pick it"],
  ["F", "Flip the cards"],
  ["N", "Start a new round"],
];

export function HowItWorks(): ReactElement {
  return (
    <details className="w-full max-w-sm text-sm text-ink-muted">
      <summary className="focus-ring cursor-pointer py-space-3 text-center">How it works</summary>
      <ol
        aria-label="steps"
        className="mt-space-3 flex list-decimal flex-col gap-space-2 pl-space-5"
      >
        {STEPS.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <ul aria-label="keyboard shortcuts" className="mt-space-3 flex flex-col gap-space-1">
        {SHORTCUTS.map(([keys, does]) => (
          <li key={keys} className="flex gap-space-3">
            <kbd className="w-16 shrink-0 font-mono text-ink">{keys}</kbd>
            <span>{does}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
