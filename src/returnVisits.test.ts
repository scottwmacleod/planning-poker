import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RETURN_VISITS, reloadIfOutdated, reportCrash, startReturnVisits } from "./returnVisits";
import type { PageNews } from "./returnVisitWorker";

const HOUR_MS = 60 * 60 * 1000;

interface Page {
  host?: string;
  isEmbedded?: boolean;
  readyState?: DocumentReadyState;
}

function openPage({
  host = "planning-poker.scottmacleod.co",
  isEmbedded = false,
  readyState = "complete",
}: Page = {}) {
  const update = vi.fn<() => Promise<void>>().mockResolvedValue();
  const unregister = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
  const postMessage = vi.fn<(news: PageNews) => void>();
  const reload = vi.fn<() => void>();
  const registration = { active: null as object | null, update, unregister };
  const register = vi.fn<(url: string) => Promise<typeof registration>>();
  register.mockResolvedValue(registration);
  vi.stubGlobal("location", { hostname: host, href: `https://${host}/room/abc12345`, reload });
  vi.stubGlobal("top", isEmbedded ? {} : globalThis.self);
  const worker = Object.assign(new EventTarget(), { controller: { postMessage } });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: Object.assign(worker, {
      register,
      getRegistration: vi.fn<() => Promise<typeof registration>>().mockResolvedValue(registration),
    }),
  });
  vi.spyOn(document, "readyState", "get").mockReturnValue(readyState);
  const tab = new EventTarget();
  vi.spyOn(document, "addEventListener").mockImplementation(tab.addEventListener.bind(tab));
  return { register, registration, update, unregister, tab, worker, postMessage, reload };
}

async function finishPromises(ticks = 12): Promise<void> {
  await Promise.resolve();
  if (ticks > 1) await finishPromises(ticks - 1);
}

async function settle(ms = 3000) {
  vi.advanceTimersByTime(ms);
  await finishPromises();
}

async function show(tab: EventTarget) {
  tab.dispatchEvent(new Event("visibilitychange"));
  await settle(0);
}

describe("saving the site for the next visit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    RETURN_VISITS.on = true;
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, "serviceWorker");
  });

  it("starts three seconds after the page has loaded", async () => {
    expect.assertions(4);
    const { register, update } = openPage({ readyState: "interactive" });
    startReturnVisits(true);
    await settle();
    expect(register).not.toHaveBeenCalled();
    globalThis.dispatchEvent(new Event("load"));
    await settle(2999);
    expect(register).not.toHaveBeenCalled();
    await settle(1);
    expect(register.mock.calls).toStrictEqual([["/sw.js"]]);
    expect(update).not.toHaveBeenCalled();
  });

  it("looks for a new version on every visit, and when shown after an hour", async () => {
    expect.assertions(3);
    const { registration, update, tab } = openPage();
    registration.active = {};
    startReturnVisits(true);
    await settle();
    expect(update.mock.calls).toStrictEqual([[]]);
    await show(tab);
    expect(update.mock.calls).toStrictEqual([[]]);
    await settle(HOUR_MS);
    await show(tab);
    expect(update.mock.calls).toStrictEqual([[], []]);
  });

  it.each([
    { where: "in local development", isLive: false, page: {} },
    { where: "on a preview", isLive: true, page: { host: "localhost" } },
    { where: "inside another page", isLive: true, page: { isEmbedded: true } },
  ])("does nothing $where", async ({ isLive, page }) => {
    expect.assertions(1);
    const { register } = openPage(page);
    startReturnVisits(isLive);
    await settle();
    expect(register).not.toHaveBeenCalled();
  });

  it("clears everything away once it's switched off", async () => {
    expect.assertions(3);
    const { register, unregister } = openPage();
    const remove = vi.fn<(name: string) => Promise<boolean>>().mockResolvedValue(true);
    vi.stubGlobal("caches", {
      keys: vi.fn<() => Promise<string[]>>().mockResolvedValue(["poker-a", "poker-b"]),
      delete: remove,
    });
    RETURN_VISITS.on = false;
    startReturnVisits(true);
    await settle();
    expect(register).not.toHaveBeenCalled();
    expect(unregister.mock.calls).toStrictEqual([[]]);
    expect(remove.mock.calls).toStrictEqual([["poker-a"], ["poker-b"]]);
  });

  it("carries on when the browser refuses", async () => {
    expect.assertions(2);
    const { register } = openPage();
    register.mockRejectedValue(new DOMException("Blocked", "SecurityError"));
    startReturnVisits(true);
    await settle();
    expect(register.mock.calls).toStrictEqual([["/sw.js"]]);
    Reflect.deleteProperty(navigator, "serviceWorker");
    startReturnVisits(true);
    await expect(settle()).resolves.toBeUndefined();
  });

  it.each([{ page: {} }, { page: { isEmbedded: true } }])(
    "tells the worker as soon as the page runs, given $page",
    ({ page }) => {
      const { postMessage } = openPage(page);
      startReturnVisits(true);
      expect(postMessage.mock.calls).toStrictEqual([["started"]]);
      reportCrash();
      const crash = {
        crashedAt: "https://planning-poker.scottmacleod.co/room/abc12345",
        script: new URL("returnVisits.ts", import.meta.url).href,
      };
      expect(postMessage.mock.calls).toStrictEqual([["started"], [crash]]);
    },
  );

  it("reloads on request only once a newer version has taken over", () => {
    const { worker, reload } = openPage();
    startReturnVisits(true);
    expect(reloadIfOutdated()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    worker.dispatchEvent(new Event("controllerchange"));
    expect(reloadIfOutdated()).toBe(true);
    expect(reload.mock.calls).toStrictEqual([[]]);
  });

  it("doesn't reload while offline, so the page isn't lost", () => {
    const { worker, reload } = openPage();
    startReturnVisits(true);
    worker.dispatchEvent(new Event("controllerchange"));
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(reloadIfOutdated()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
