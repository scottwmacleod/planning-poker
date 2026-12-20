import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import { HowItWorks } from "./HowItWorks";
import { InviteTeam } from "./InviteTeam";

function inviteSkippedKey(roomId: string) {
  return `poker-invite-skipped:${roomId}`;
}

export function RoomStage({
  roomId,
  company,
  children,
}: {
  roomId: string;
  company: boolean;
  children: ReactNode;
}): ReactElement {
  const [inviteDone, setInviteDone] = useState(
    () => sessionStorage.getItem(inviteSkippedKey(roomId)) === "true",
  );
  if (company && !inviteDone) setInviteDone(true);

  function skip() {
    sessionStorage.setItem(inviteSkippedKey(roomId), "true");
    setInviteDone(true);
  }

  return (
    <>
      {inviteDone ? children : <InviteTeam roomId={roomId} onSkip={skip} />}
      <HowItWorks />
    </>
  );
}
