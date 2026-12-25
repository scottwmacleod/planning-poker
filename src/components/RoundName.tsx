import type { ReactElement } from "react";
import { useRef, useState } from "react";

import type { ClientMessage } from "../../lib/types";

export function RoundName({
  topic,
  send,
}: {
  topic: string;
  send: (message: ClientMessage) => void;
}): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);

  function commit() {
    const changed = !cancelled.current && draft !== null && draft.trim() !== topic;
    if (changed) send({ type: "setTopic", topic: draft });
    cancelled.current = false;
    setDraft(null);
  }

  return (
    <div className="flex w-full justify-center">
      <label htmlFor="round-name" className="sr-only">
        Round name
      </label>
      <input
        id="round-name"
        value={draft ?? topic}
        onChange={(e) => {
          setDraft(e.target.value);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") cancelled.current = true;
          if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
        }}
        maxLength={80}
        enterKeyHint="done"
        autoComplete="off"
        placeholder="What are we estimating?"
        className="focus-ring w-full max-w-xl rounded-1 border border-transparent bg-transparent px-space-2 py-space-1 text-center text-2xl font-bold text-ink placeholder:text-ink-muted/70 hover:border-line"
      />
    </div>
  );
}
