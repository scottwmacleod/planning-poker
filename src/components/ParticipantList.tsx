import type { ReactNode } from "react";

import type { Participant, Phase } from "../../lib/types";

interface ParticipantListProps {
  participants: Record<string, Participant>;
  phase: Phase;
  myId: string;
  compact?: boolean;
}

type Status = "voted" | "thinking" | "observing" | "no-vote";

const SIGN: Record<Status, { sign: string; classes: string }> = {
  voted: { sign: "+", classes: "text-signal-ink" },
  thinking: { sign: "~", classes: "text-ink-muted" },
  observing: { sign: "·", classes: "text-ink-muted" },
  "no-vote": { sign: "−", classes: "text-signal-ink" },
};

function statusOf(p: Participant, phase: Phase): Status {
  if (p.isSpectator) return "observing";
  if (p.vote !== null) return "voted";
  return phase === "revealed" ? "no-vote" : "thinking";
}

function srText(status: Status): string {
  switch (status) {
    case "observing":
      return "observing";
    case "no-vote":
      return "did not vote";
    case "thinking":
      return "still thinking";
    case "voted":
      return "voted";
  }
}

export default function ParticipantList({
  participants,
  phase,
  myId,
  compact,
}: ParticipantListProps) {
  const list = Object.values(participants);

  if (compact) {
    return (
      <ul className="flex items-center gap-space-2 overflow-x-auto py-space-2 px-space-1">
        {list.map((p) => {
          const status = statusOf(p, phase);
          return (
            <li
              key={p.id}
              className="flex items-center gap-space-2 border border-line px-space-3 py-space-1 shrink-0 text-xs"
            >
              <Sign status={status} />
              <span
                className={`whitespace-nowrap max-w-20 truncate ${status === "observing" ? "text-ink-muted" : "text-ink"}`}
              >
                {p.name}
              </span>
              {p.id === myId && <span className="text-ink-muted">You</span>}
              <StatusText p={p} status={status} phase={phase} />
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-space-2 w-full max-w-xs">
      <h2 className="text-xs text-ink-muted">Participants ({list.length})</h2>
      <ul className="border border-line divide-y divide-line">
        {list.map((p) => {
          const status = statusOf(p, phase);
          return (
            <li
              key={p.id}
              className="flex items-center justify-between gap-space-2 px-space-3 py-space-2 text-sm"
            >
              <div className="flex items-start gap-space-2 min-w-0">
                <Sign status={status} />
                <div className="flex flex-col min-w-0">
                  <span className="flex items-center gap-space-2 min-w-0">
                    <span
                      title={p.name}
                      className={`truncate ${status === "observing" ? "text-ink-muted" : "text-ink"}`}
                    >
                      {p.name}
                    </span>
                    {p.id === myId && <span className="text-ink-muted text-xs shrink-0">You</span>}
                  </span>
                  {status === "observing" && <ObservingTag />}
                </div>
              </div>
              {status !== "observing" && <StatusText p={p} status={status} phase={phase} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ObservingTag() {
  return <span className="text-xs text-ink-muted">Observing</span>;
}

function Sign({ status }: { status: Status }) {
  return (
    <span
      aria-hidden="true"
      className={`w-5 h-5 inline-flex items-center justify-center shrink-0 ${SIGN[status].classes}`}
    >
      {SIGN[status].sign}
    </span>
  );
}

function StatusText({
  p,
  status,
  phase,
}: {
  p: Participant;
  status: Status;
  phase: Phase;
}): ReactNode {
  if (status === "observing") {
    return <ObservingTag />;
  }
  if (phase === "revealed") {
    if (status === "no-vote") {
      return (
        <>
          <span className="text-xs text-ink-muted">No vote</span>
          <span className="sr-only">did not vote</span>
        </>
      );
    }
    return (
      <>
        <span aria-hidden="true" className="font-semibold text-ink">
          {p.vote}
        </span>
        <span className="sr-only">voted {p.vote}</span>
      </>
    );
  }
  return <span className="sr-only">{srText(status)}</span>;
}
