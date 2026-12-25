import type { ReactElement } from "react";

import { reloadIfOutdated } from "../returnVisits";
import { Button } from "./ui";

export function CantReachRoom({ onRetry }: { onRetry: () => void }): ReactElement {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-space-4 bg-ground p-space-5 text-ink">
      <output className="max-w-sm text-center text-ink-muted">
        Can’t reach this room. Check your connection or VPN, then try again.
      </output>
      <Button
        variant="primary"
        size="md"
        onClick={() => {
          if (!reloadIfOutdated()) onRetry();
        }}
      >
        Try again
      </Button>
    </main>
  );
}
