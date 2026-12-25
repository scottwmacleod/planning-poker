import { describe, expect, it, vi } from "vitest";

const { broken, told, reportCrash } = vi.hoisted(() => {
  const heard = Promise.withResolvers<boolean>();
  return {
    broken: new Error("broken release"),
    told: heard.promise,
    reportCrash: vi.fn<() => void>(() => {
      heard.resolve(true);
    }),
  };
});

vi.mock(import("./analytics"), () => ({ startAnalytics: vi.fn<() => void>() }));
vi.mock(import("./returnVisits"), () => ({ reportCrash }));
vi.mock(import("./App"), () => ({
  default: () => {
    throw broken;
  },
}));

describe("a crash that empties the page", () => {
  it("is reported, and the worker is told", async () => {
    expect.assertions(2);
    const reported = vi.fn<(error: unknown) => void>();
    vi.stubGlobal("reportError", reported);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
    document.body.innerHTML = '<div id="root"></div>';
    await import("./main");
    await expect(told).resolves.toBe(true);
    expect(reported.mock.calls).toStrictEqual([[broken]]);
  });
});
