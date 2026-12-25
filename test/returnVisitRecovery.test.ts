// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deploy, deployed, pageOf, visited } from "./browser/releases";

async function finishPromises(ticks = 40): Promise<void> {
  await Promise.resolve();
  if (ticks > 1) await finishPromises(ticks - 1);
}

function crash(version: string, path: string) {
  const site = "https://poker.test";
  return { crashedAt: site + path, script: `${site}/assets/index-${version}.js` };
}

async function wait(ms: number) {
  vi.advanceTimersByTime(ms);
  await finishPromises();
}

describe("a saved page that doesn't work", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is opened from the network, once, if it hasn't started after ten seconds", async () => {
    expect.assertions(4);
    const browser = await visited("a");
    const tab = await browser.visit("/room/abc12345");
    browser.state.site = deployed("b");
    await wait(9999);
    expect(tab).toMatchObject({ loads: 1, shown: pageOf("a") });
    await wait(1);
    expect(tab).toMatchObject({ loads: 2, shown: pageOf("b") });
    await wait(60_000);
    expect(tab.loads).toBe(2);
    await expect(browser.open("/")).resolves.toBe(pageOf("b"));
  });

  it("is opened from the network at once if a new version is found before it starts", async () => {
    expect.assertions(1);
    const browser = await visited("a");
    const tab = await browser.visit("/");
    await deploy(browser, "b");
    await finishPromises();
    expect(tab).toMatchObject({ loads: 2, shown: pageOf("b") });
  });

  it("is opened from the network, once and where you were, when it crashes later", async () => {
    expect.assertions(3);
    const browser = await visited("a");
    const tab = await browser.visit("/");
    await browser.hear(tab, "started");
    browser.state.site = deployed("b");
    const navigate = vi.spyOn(tab, "navigate");
    await browser.hear(tab, crash("a", "/room/abc12345"));
    expect(tab).toMatchObject({ loads: 2, shown: pageOf("b") });
    await browser.hear(tab, crash("b", "/room/abc12345"));
    expect(tab.loads).toBe(2);
    expect(navigate.mock.calls).toStrictEqual([["https://poker.test/room/abc12345"]]);
  });

  it("moves to the new saved version, and keeps it, when it crashes after an update", async () => {
    expect.assertions(2);
    const browser = await visited("a");
    const tab = await browser.visit("/");
    await browser.hear(tab, "started");
    await deploy(browser, "b");
    await browser.hear(tab, crash("a", "/"));
    expect(tab).toMatchObject({ loads: 2, shown: pageOf("b") });
    expect(browser.savedFiles()).toContain("/");
  });

  it("is left alone once it has started, even when a new version is found", async () => {
    expect.assertions(1);
    const browser = await visited("a");
    const tab = await browser.visit("/");
    await browser.hear(tab, "started");
    await deploy(browser, "b");
    await wait(60_000);
    expect(tab).toMatchObject({ loads: 1, shown: pageOf("a") });
  });

  it("is left alone while its tab is in the background", async () => {
    expect.assertions(2);
    const browser = await visited("a");
    const tab = await browser.visit("/", "hidden");
    await wait(60_000);
    expect(tab.loads).toBe(1);
    expect(browser.savedFiles()).toContain("/");
  });
});
