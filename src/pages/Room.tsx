import { type MouseEvent, type RefObject, useEffect, useRef, useState } from "react";

import type { Participant } from "../../lib/types";
import ParticipantList from "../components/ParticipantList";
import PresenceNotices from "../components/PresenceNotices";
import { RoomStage } from "../components/RoomStage";
import {
  Button,
  Checkbox,
  Field,
  Input,
  segmentClass,
  Toggle,
  ToggleGroup,
} from "../components/ui";
import VoteResults from "../components/VoteResults";
import { VotingPanel } from "../components/VotingPanel";
import { navigate } from "../navigation";
import { useRoomConnection } from "../useRoomConnection";

const COPY_LABELS = { idle: "Copy link", copied: "Copied", failed: "Copy failed" };
const COPY_ANNOUNCEMENTS = {
  idle: "",
  copied: "Room link copied to clipboard",
  failed: "Couldn’t copy the link. Copy it from the address bar instead.",
};

function persistName(n: string) {
  localStorage.setItem("poker-name", n);
}

function persistSpectator(v: boolean) {
  localStorage.setItem("poker-spectator", String(v));
}

function NameEditor({
  participant,
  editing,
  inputRef,
  onStartEdit,
  onCommit,
  onCancel,
}: {
  participant: Participant;
  editing: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onStartEdit: () => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const refocusButton = useRef(false);
  useEffect(() => {
    if (!editing && refocusButton.current) {
      refocusButton.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);

  if (editing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          refocusButton.current = true;
          onCommit();
        }}
      >
        <label htmlFor="rename-input" className="sr-only">
          Your name
        </label>
        <Input
          id="rename-input"
          ref={inputRef}
          autoFocus
          defaultValue={participant.name}
          onBlur={onCommit}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              refocusButton.current = true;
              onCancel();
            }
          }}
          maxLength={24}
          autoComplete="nickname"
          enterKeyHint="done"
          size="sm"
          className="w-28"
        />
      </form>
    );
  }

  return (
    <Button
      ref={buttonRef}
      onClick={onStartEdit}
      className="inline-flex max-w-40 items-center gap-space-1 max-sm:min-h-11"
    >
      <span className="min-w-0 truncate">{participant.name}</span>
      <svg
        viewBox="0 0 16 16"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        className="shrink-0"
      >
        <path d="M10.5 2.5 13.5 5.5 5.5 13.5H2.5V10.5Z" />
        <path d="M9 4 12 7" />
      </svg>
      <span className="sr-only">Edit your name</span>
    </Button>
  );
}

const ROLES = [
  { value: "vote", label: "Vote" },
  { value: "observe", label: "Observe" },
] as const;

function SpectatorToggle({
  participant,
  onToggle,
}: {
  participant: Participant;
  onToggle: () => void;
}) {
  const current = participant.isSpectator ? "observe" : "vote";

  return (
    <ToggleGroup
      aria-label="Your role"
      value={[current]}
      onValueChange={([picked]) => {
        if (picked !== undefined && picked !== current) onToggle();
      }}
      deselectable={false}
      className="flex"
    >
      {ROLES.map(({ value, label }) => (
        <Toggle key={value} value={value} className={segmentClass(current === value, "sm")}>
          {label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

function waitingScreen({
  roomFull,
  unreachable,
  retry,
}: {
  roomFull: boolean;
  unreachable: boolean;
  retry: () => void;
}) {
  if (roomFull) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-space-4 bg-ground p-space-5 text-ink">
        <output className="text-center text-ink-muted">
          This room is full. Try again later, or start a new room.
        </output>
        <Button
          variant="primary"
          size="md"
          onClick={() => {
            navigate("/");
          }}
        >
          Start a new room
        </Button>
      </main>
    );
  }
  if (unreachable) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-space-4 bg-ground p-space-5 text-ink">
        <output className="max-w-sm text-center text-ink-muted">
          Can’t reach this room. Check your connection or VPN, then try again.
        </output>
        <Button variant="primary" size="md" onClick={retry}>
          Try again
        </Button>
      </main>
    );
  }
  return (
    <main className="flex min-h-dvh items-center justify-center bg-ground text-ink">
      <output className="text-ink-muted">Connecting…</output>
    </main>
  );
}

export default function RoomPage({ id }: { id: string }) {
  const [name, setName] = useState<string | null>(() => localStorage.getItem("poker-name"));
  const [isSpectator, setIsSpectator] = useState(
    () => localStorage.getItem("poker-spectator") === "true",
  );
  const [nameInput, setNameInput] = useState("");
  const [copyStatus, setCopyStatus] = useState<keyof typeof COPY_LABELS>("idle");
  const [isEditingName, setIsEditingName] = useState(false);
  const copyResetRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const {
    room: roomState,
    selfId: myId,
    full: roomFull,
    unreachable,
    reconnecting,
    retry,
    send,
  } = useRoomConnection(id, name === null || name === "" ? null : { name, isSpectator });

  useEffect(() => () => clearTimeout(copyResetRef.current), []);

  function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    const n = nameInput.trim();
    if (!n) return;
    persistName(n);
    persistSpectator(isSpectator);
    setName(n);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
    clearTimeout(copyResetRef.current);
    copyResetRef.current = setTimeout(() => setCopyStatus("idle"), 2000);
  }

  function commitRename() {
    if (!isEditingName) return;
    setIsEditingName(false);
    const n = nameInputRef.current?.value.trim() ?? "";
    if (!n || n === myParticipant?.name) return;
    persistName(n);
    send({ type: "rename", name: n });
  }

  function toggleSpectator() {
    if (!myParticipant) return;
    const next = !myParticipant.isSpectator;
    persistSpectator(next);
    send({ type: "setSpectator", isSpectator: next });
  }

  if (!name) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-space-6 bg-ground p-space-5 text-ink">
        <h1 className="text-2xl font-bold">
          Join room <span className="text-ink-muted">{id}</span>
        </h1>
        <form onSubmit={handleJoin} className="flex flex-col gap-space-4 w-full max-w-sm">
          <Field
            id="player-name"
            label="Your name"
            autoFocus
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="e.g. Alice"
            maxLength={24}
            autoComplete="nickname"
            enterKeyHint="go"
          />
          <Checkbox
            label="I’m just observing"
            checked={isSpectator}
            onChange={(e) => setIsSpectator(e.target.checked)}
          />
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={!nameInput.trim()}
            className="w-full"
          >
            Enter room
          </Button>
        </form>
      </main>
    );
  }

  if (roomFull || !roomState) {
    return waitingScreen({ roomFull, unreachable, retry });
  }

  function goHome(e: MouseEvent<HTMLAnchorElement>) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate("/");
  }

  const myParticipant = roomState.participants[myId];
  const company = Object.keys(roomState.participants).length > 1;

  return (
    <main className="flex min-h-dvh flex-col bg-ground text-ink">
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {roomState.phase === "revealed" ? "Cards revealed" : "Voting in progress"}
      </p>

      <header className="flex items-center justify-between gap-space-2 px-space-4 sm:px-space-5 py-space-3 sm:py-space-4 border-b border-line shrink-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-space-3 gap-y-space-2">
          <h1 className="text-sm">
            <a
              href="/"
              aria-label="planning-poker, leave room and go to the homepage"
              onClick={goHome}
              className="sm-mark focus-ring"
            >
              planning-poker
              <span className="sm-cursor sm-cursor-r" aria-hidden="true" />
            </a>
          </h1>
          <span className="hidden font-mono text-sm text-ink-muted sm:inline">{id}</span>
          {myParticipant && (
            <>
              <NameEditor
                participant={myParticipant}
                editing={isEditingName}
                inputRef={nameInputRef}
                onStartEdit={() => setIsEditingName(true)}
                onCommit={commitRename}
                onCancel={() => setIsEditingName(false)}
              />
              <SpectatorToggle participant={myParticipant} onToggle={toggleSpectator} />
            </>
          )}
        </div>
        <div className="shrink-0">
          <Button onClick={copyLink} className="max-sm:min-h-11 max-sm:min-w-11 max-sm:px-0">
            <span className="max-sm:sr-only">{COPY_LABELS[copyStatus]}</span>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="mx-auto size-5 sm:hidden"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1 1" />
              <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1-1" />
            </svg>
          </Button>
          <div aria-live="polite" aria-atomic="true" className="sr-only">
            {COPY_ANNOUNCEMENTS[copyStatus]}
          </div>
        </div>
      </header>

      <output>
        {reconnecting && (
          <p className="border-b border-line bg-ink/5 px-space-4 py-space-2 text-center text-sm text-ink-muted">
            Reconnecting…
          </p>
        )}
      </output>

      <div
        inert={reconnecting}
        className={`md:hidden border-b border-line px-space-3 ${reconnecting ? "opacity-60" : ""}`}
      >
        <ParticipantList
          participants={roomState.participants}
          phase={roomState.phase}
          myId={myId}
          compact
        />
      </div>

      <div
        inert={reconnecting}
        className={`relative flex flex-1 overflow-hidden ${reconnecting ? "opacity-60" : ""}`}
      >
        <PresenceNotices participants={roomState.participants} selfId={myId} />

        <aside className="hidden md:block w-64 shrink-0 p-space-5 border-r border-line overflow-y-auto">
          <ParticipantList
            participants={roomState.participants}
            phase={roomState.phase}
            myId={myId}
          />
        </aside>

        <section className="flex-1 flex flex-col items-center justify-center gap-space-5 sm:gap-space-6 p-space-4 sm:p-space-5 overflow-y-auto">
          <RoomStage roomId={id} company={company}>
            {roomState.phase === "revealed" ? (
              <VoteResults
                participants={roomState.participants}
                deck={roomState.deck}
                onNewRound={() => send({ type: "newRound" })}
              />
            ) : (
              <VotingPanel room={roomState} self={myParticipant} send={send} />
            )}
          </RoomStage>
        </section>
      </div>
    </main>
  );
}
