import type { ReactElement } from "react";
import { useEffect, useState } from "react";

import type { ClientMessage, RoomState } from "../../lib/types";
import { readStored, writeStored } from "../storage";
import { HowItWorks } from "./HowItWorks";
import { InviteTeam } from "./InviteTeam";
import { RoundName } from "./RoundName";
import VoteResults from "./VoteResults";
import { VotingPanel } from "./VotingPanel";

function inviteDoneKey(roomId: string) {
  return `poker-invite-skipped:${roomId}`;
}

export function RoomStage({
  roomId,
  room,
  selfId,
  reconnecting,
  send,
}: {
  roomId: string;
  room: RoomState;
  selfId: string;
  reconnecting: boolean;
  send: (...messages: ClientMessage[]) => void;
}): ReactElement {
  const [inviteDone, setInviteDone] = useState(
    () => readStored("sessionStorage", inviteDoneKey(roomId)) === "true",
  );
  const company = Object.keys(room.participants).length > 1;
  if (company && !inviteDone) setInviteDone(true);

  useEffect(() => {
    if (inviteDone) writeStored("sessionStorage", inviteDoneKey(roomId), "true");
  }, [inviteDone, roomId]);

  function skip() {
    setInviteDone(true);
  }

  function round() {
    if (room.phase === "revealed") {
      return (
        <VoteResults
          participants={room.participants}
          deck={room.deck}
          onNewRound={() => {
            send({ type: "newRound" });
          }}
        />
      );
    }
    return (
      <VotingPanel
        room={room}
        self={room.participants[selfId]}
        reconnecting={reconnecting}
        send={send}
      />
    );
  }

  return (
    <>
      {inviteDone ? (
        <>
          <RoundName topic={room.topic} send={send} />
          {round()}
        </>
      ) : (
        <InviteTeam roomId={roomId} onSkip={skip} />
      )}
      <HowItWorks />
    </>
  );
}
