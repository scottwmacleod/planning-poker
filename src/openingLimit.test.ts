import { describe, expect, it, vi } from "vitest";

import { OpeningLimit } from "./openingLimit";

function pageTook(ms: number): void {
  const page = { entryType: "navigation", requestStart: 50, responseStart: 50 + ms };
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([
    { ...page, name: "", startTime: 0, duration: 0, toJSON: () => page },
  ]);
}

function nextLimits(limit: OpeningLimit, count: number): number[] {
  return Array.from({ length: count }, () => {
    const next = limit.next();
    limit.timedOut();
    return next;
  });
}

describe("how long a connection may take to open", () => {
  it("is 4 seconds, with a longer try third and every third after that", () => {
    const limits = nextLimits(new OpeningLimit(), 7);
    expect(limits).toStrictEqual([4000, 4000, 10_000, 4000, 4000, 10_000, 4000]);
  });

  it("is 15 seconds from the start if the page took a second to answer", () => {
    pageTook(999);
    expect(new OpeningLimit().next()).toBe(4000);
    pageTook(1000);
    expect(nextLimits(new OpeningLimit(), 3)).toStrictEqual([15_000, 15_000, 15_000]);
  });

  it("follows how long the last connection took to open", () => {
    const limit = new OpeningLimit();
    limit.opened(3000);
    expect(limit.next()).toBe(15_000);
    limit.opened(2999);
    expect(limit.next()).toBe(4000);
  });

  it("starts the count again once a connection opens, and learns nothing from a retry", () => {
    const limit = new OpeningLimit();
    nextLimits(limit, 2);
    limit.opened(null);
    expect(limit.next()).toBe(4000);
    limit.opened(3000);
    limit.opened(null);
    expect(limit.next()).toBe(15_000);
  });
});
