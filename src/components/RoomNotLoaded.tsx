import type { ReactElement } from "react";

import { CantReachRoom } from "./CantReachRoom";

export function RoomNotLoaded(): ReactElement {
  return (
    <CantReachRoom
      onRetry={() => {
        globalThis.location.reload();
      }}
    />
  );
}
