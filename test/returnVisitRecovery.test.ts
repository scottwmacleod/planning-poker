// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deploy, deployed, pageOf, visited } from "./browser/releases";

async function finishPromises(ticks = 40): Promise<void> {
  await Promise.resolve();
  if (ticks > 1) await finishPromises(ticks - 1);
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

  it("is opened from the network, once, when it crashes later", async () => {
    expect.assertions(2);
    const browser = await visited("a");
    const tab = await browser.visit("/room/abc12345");
    await browser.hear(tab, "started");
    browser.state.site = deployed("b");
    await browser.hear(tab, "stopped");
    expect(tab).toMatchObject({ loads: 2, shown: pageOf("b") });
    await browser.hear(tab, "stopped");
    expect(tab.loads).toBe(2);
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
