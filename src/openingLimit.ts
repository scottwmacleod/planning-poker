const LIMITS_MS = [4000, 4000, 10_000] as const;
const SLOW_LINK_LIMIT_MS = 15_000;
const SLOW_ROUND_TRIP_MS = 1000;
const ROUND_TRIPS_TO_OPEN = 3;

function isPageLoad(entry: PerformanceEntry): entry is PerformanceNavigationTiming {
  return entry.entryType === "navigation";
}

function pageCameSlowly(): boolean {
  const page = performance.getEntriesByType("navigation").find((entry) => isPageLoad(entry));
  return page !== undefined && page.responseStart - page.requestStart >= SLOW_ROUND_TRIP_MS;
}

export class OpeningLimit {
  private slowLink = pageCameSlowly();
  private timeouts = 0;

  public next(): number {
    if (this.slowLink) return SLOW_LINK_LIMIT_MS;
    return LIMITS_MS[this.timeouts % LIMITS_MS.length] ?? LIMITS_MS[0];
  }

  public timedOut(): void {
    this.timeouts += 1;
  }

  public opened(firstTryMs: number | null): void {
    this.timeouts = 0;
    if (firstTryMs === null) return;
    this.slowLink = firstTryMs >= SLOW_ROUND_TRIP_MS * ROUND_TRIPS_TO_OPEN;
  }
}
