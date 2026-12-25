import { describe, expect, it, vi } from "vitest";

const { broken, told, tellWorker } = vi.hoisted(() => {
  const heard = Promise.withResolvers<string>();
  return {
    broken: new Error("broken release"),
    told: heard.promise,
    tellWorker: vi.fn<(news: string) => void>(heard.resolve),
  };
});

vi.mock(import("./analytics"), () => ({ startAnalytics: vi.fn<() => void>() }));
vi.mock(import("./returnVisits"), () => ({ tellWorker }));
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
    await expect(told).resolves.toBe("stopped");
    expect(reported.mock.calls).toStrictEqual([[broken]]);
  });
});
