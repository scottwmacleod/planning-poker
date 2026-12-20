import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";

import { AUTO_REVEAL_DELAY_MS } from "../../lib/types";
import { roomPath } from "../navigation";
import { Button } from "./ui";

const COPY_LABELS = { idle: "Copy link", copied: "Copied", failed: "Copy failed" };
const COPY_ANNOUNCEMENTS = {
  idle: "",
  copied: "Room link copied to clipboard",
  failed: "Couldn’t copy the link. Copy it from the box above instead.",
};

export function InviteTeam({
  roomId,
  onSkip,
}: {
  roomId: string;
  onSkip: () => void;
}): ReactElement {
  const link = `${globalThis.location.origin}${roomPath(roomId)}`;
  const canShare = typeof navigator.share === "function";
  const [copyStatus, setCopyStatus] = useState<keyof typeof COPY_LABELS>("idle");
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => {
      setCopyStatus("idle");
    }, 2000);
  }

  async function share() {
    await navigator.share({ title: "Planning poker room", url: link }).catch(() => null);
  }

  return (
    <section
      aria-labelledby="invite-heading"
      className="flex w-full max-w-sm flex-col items-center gap-space-5 text-center"
    >
      <div>
        <h2 id="invite-heading" className="text-2xl font-bold">
          Invite your team
        </h2>
        <p className="mt-space-2 text-ink-muted">
          {`Send this link to the people estimating with you. Cards flip ${AUTO_REVEAL_DELAY_MS / 1000} seconds after everyone’s voted.`}
        </p>
      </div>
      <p className="w-full truncate rounded-1 border border-line bg-ink/5 px-space-3 py-space-2 font-mono text-sm">
        {link.replace(/^https?:\/\//u, "")}
      </p>
      <div className="flex w-full gap-space-3">
        {canShare && (
          <Button variant="primary" size="lg" className="flex-1" onClick={share}>
            Share link
          </Button>
        )}
        <Button
          variant={canShare ? "outline" : "primary"}
          size="lg"
          className="flex-1"
          onClick={copy}
        >
          {COPY_LABELS[copyStatus]}
        </Button>
      </div>
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {COPY_ANNOUNCEMENTS[copyStatus]}
      </p>
      <button
        type="button"
        onClick={onSkip}
        className="focus-ring text-sm text-ink-muted underline underline-offset-4 hover:text-ink"
      >
        Start voting on my own
      </button>
    </section>
  );
}
