// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RETURN_VISITS } from "../src/returnVisits";
import { removeReturnVisits, workerSource } from "../src/returnVisitWorker";
import { buildSite } from "./browser/builtSite";
import { DAY_MS, deploy, deployed, pageOf, visited, workerOf } from "./browser/releases";
import { fakeBrowser } from "./browser/worker";
import type { Site } from "./browser/worker";

function partlyDeployed(rest: string, swapped: string, broken: () => Response) {
  return (file: string) => (file === swapped ? broken() : deployed(rest)(file));
}

function rememberedWrongly(remembered: string, live: string): Site {
  return (file, cache) => deployed(cache === "default" ? remembered : live)(file);
}

function whileOn<Saved, None>(saved: Saved, otherwise: None): Saved | None {
  return RETURN_VISITS.on ? saved : otherwise;
}

describe("a return visit", () => {
  it.each(["/", "/?ref=x", "/room/abc12345", "/room/abc12345/"])(
    "shows the saved page at %s without waiting for the network",
    async (url) => {
      expect.assertions(3);
      const browser = await visited("a");
      await expect(browser.open(url)).resolves.toBe(pageOf("a"));
      await expect(browser.request("/assets/Room-a.js")).resolves.toMatchObject({ status: 200 });
      expect(browser.fetched).toStrictEqual([]);
    },
  );

  it("keeps the page's security headers", async () => {
    expect.assertions(1);
    const browser = await visited("a");
    const page = await browser.request("/", { mode: "navigate" });
    expect(page?.headers.get("x-frame-rule")).toBe("portfolio");
  });

  it("goes to the network when the page is reloaded", async () => {
    expect.assertions(2);
    const browser = await visited("a");
    await expect(browser.open("/", { cache: "no-cache" })).resolves.toBeNull();
    await expect(browser.open("/", { cache: "reload" })).resolves.toBeNull();
  });

  it.each([
    { what: "analytics", url: "/_sm/static/array.js", options: {} },
    { what: "Vercel's scripts", url: "/_vercel/insights/script.js", options: {} },
    { what: "its own script", url: "/sw.js", options: {} },
    { what: "other pages", url: "/og-image.png", options: { mode: "navigate" as const } },
    { what: "another site", url: "https://rooms.example/assets/index-a.js", options: {} },
    { what: "anything sent", url: "/assets/index-a.js", options: { method: "POST" } },
    {
      what: "part of a file",
      url: "/assets/index-a.js",
      options: { headers: new Headers({ range: "bytes=0-1" }) },
    },
  ])("leaves $what alone", async ({ url, options }) => {
    expect.assertions(1);
    const browser = await visited("a");
    await expect(browser.request(url, options)).resolves.toBeNull();
  });
});

describe("an old copy", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is used for 15 days, then the network is asked first", async () => {
    expect.assertions(3);
    const browser = await visited("a");
    vi.advanceTimersByTime(15 * DAY_MS - 1);
    await browser.open("/");
    expect(browser.fetched).toStrictEqual([]);
    browser.state.site = deployed("b");
    vi.advanceTimersByTime(1);
    await expect(browser.open("/")).resolves.toBe(pageOf("b"));
    await expect(browser.open("/")).resolves.toBe(pageOf("b"));
  });

  it("is good for another 15 days once the network says it's still current", async () => {
    expect.assertions(3);
    const browser = await visited("a");
    vi.advanceTimersByTime(16 * DAY_MS);
    await browser.open("/room/abc12345");
    expect(browser.fetched).toStrictEqual(["/room/abc12345"]);
    await expect(browser.open("/")).resolves.toBe(pageOf("a"));
    expect(browser.fetched).toHaveLength(1);
  });

  it("never saves a room's address when it's renewed from a room", async () => {
    expect.assertions(2);
    const browser = await visited("a");
    vi.advanceTimersByTime(16 * DAY_MS);
    await browser.open("/room/secret12");
    expect(browser.fetched).toStrictEqual(["/room/secret12"]);
    expect(browser.savedFiles()).toStrictEqual(["/", "/assets/Room-a.js", "/assets/index-a.js"]);
  });

  it("isn't trusted when the device's clock has gone backwards", async () => {
    expect.assertions(1);
    const browser = await visited("a");
    vi.setSystemTime(Date.now() - DAY_MS);
    await browser.open("/");
    expect(browser.fetched).toStrictEqual(["/"]);
  });
});

describe("a new version", () => {
  it("is used by the next visit, while open tabs can still load the version before", async () => {
    expect.assertions(3);
    const browser = await visited("a");
    await deploy(browser, "b");
    await expect(browser.open("/")).resolves.toBe(pageOf("b"));
    const olderFile = await browser.request("/assets/Room-a.js");
    await expect(olderFile?.text()).resolves.toBe("/assets/Room-a.js");
    await deploy(browser, "c");
    expect([...browser.saved.keys()]).toStrictEqual(["poker-b", "poker-c"]);
  });

  it("keeps the version open tabs are using after a rollback", async () => {
    expect.assertions(1);
    const browser = await visited("a");
    await deploy(browser, "b");
    await deploy(browser, "a");
    await deploy(browser, "c");
    expect([...browser.saved.keys()]).toStrictEqual(["poker-a", "poker-c"]);
  });

  it.each([
    { what: "a page where a script should be", broken: () => deployed("b")("/") },
    { what: "a missing file", broken: () => new Response("", { status: 404 }) },
    { what: "a server error", broken: () => new Response("", { status: 500 }) },
    {
      what: "no network",
      broken: () => {
        throw new TypeError("Failed to fetch");
      },
    },
  ])("isn't used at all after $what", async ({ broken }) => {
    expect.assertions(3);
    const browser = await visited("a");
    browser.state.site = partlyDeployed("b", "/assets/Room-b.js", broken);
    await expect(browser.install(workerOf("b"))).resolves.toBe(false);
    expect([...browser.saved.keys()]).toStrictEqual(["poker-a"]);
    await expect(browser.open("/")).resolves.toBe(pageOf("a"));
  });

  it("is fetched again when the browser remembers a page where a script should be", async () => {
    expect.assertions(2);
    const browser = await visited("a");
    browser.state.site = rememberedWrongly("c", "b");
    await expect(browser.install(workerOf("b"))).resolves.toBe(true);
    await expect(browser.open("/")).resolves.toBe(pageOf("b"));
  });

  it("isn't used when the page comes from another deploy", async () => {
    expect.assertions(2);
    const browser = await visited("a");
    browser.state.site = partlyDeployed("b", "/", () => deployed("c")("/"));
    await expect(browser.install(workerOf("b"))).resolves.toBe(false);
    await expect(browser.open("/")).resolves.toBe(pageOf("a"));
  });

  it("isn't half saved when storage is full, and the old page isn't kept", async () => {
    expect.assertions(3);
    const browser = await visited("a");
    browser.storage.isFull = true;
    await expect(deploy(browser, "b")).resolves.toBe(false);
    expect([...browser.saved.keys()]).toStrictEqual(["poker-a"]);
    await expect(browser.open("/")).resolves.toBe(pageOf("b"));
  });
});

describe("when the saved copy can't be read", () => {
  it("uses the network if storage is blocked", async () => {
    expect.assertions(2);
    const browser = await visited("a");
    browser.storage.isBlocked = true;
    await expect(browser.open("/")).resolves.toBe(pageOf("a"));
    await browser.request("/assets/index-a.js");
    expect(browser.fetched).toStrictEqual(["/", "/assets/index-a.js"]);
  });

  it("uses the network if the browser has cleared it, and saves no page without its files", async () => {
    expect.assertions(3);
    const browser = await visited("a");
    browser.saved.clear();
    await expect(browser.open("/")).resolves.toBe(pageOf("a"));
    await browser.request("/assets/index-a.js");
    expect(browser.fetched).toStrictEqual(["/", "/assets/index-a.js"]);
    expect(browser.savedFiles()).toStrictEqual([]);
  });
});

describe("the off switch", () => {
  it("deletes every saved copy, unregisters and answers nothing", async () => {
    expect.assertions(4);
    const browser = await visited("a");
    await deploy(browser, "b");
    await browser.install(workerSource(removeReturnVisits, { prefix: "poker-" }));
    expect(browser.saved.size).toBe(0);
    expect(browser.state.isRegistered).toBe(false);
    await expect(browser.open("/")).resolves.toBeNull();
    await expect(browser.request("/assets/index-b.js")).resolves.toBeNull();
  });
});

describe("the built site", () => {
  it("installs, then opens a room without the network unless it's switched off", async () => {
    expect.assertions(4);
    const site = await buildSite();
    const browser = fakeBrowser(site.respond);
    await expect(browser.install(site.text("/sw.js"))).resolves.toBe(true);
    expect(browser.savedFiles()).toStrictEqual(
      whileOn(expect.arrayContaining(["/", ...site.scripts]), []),
    );
    browser.fetched.length = 0;
    await expect(browser.open("/room/abc12345")).resolves.toBe(
      whileOn(site.text("/index.html"), null),
    );
    expect(browser.fetched).toStrictEqual([]);
  });
});
