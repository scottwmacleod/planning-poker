import { serveReturnVisits, workerSource } from "../../src/returnVisitWorker";
import { fakeBrowser } from "./worker";
import type { FakeBrowser, Site } from "./worker";

export const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_HEADERS = { "content-type": "text/html; charset=utf-8", "x-frame-rule": "portfolio" };

export function pageOf(version: string): string {
  return `<script src="/assets/index-${version}.js"></script><p>${version}</p>`;
}

export function deployed(version: string): Site {
  return (file: string) =>
    file.endsWith(`-${version}.js`)
      ? new Response(file, { headers: { "content-type": "text/javascript" } })
      : new Response(pageOf(version), { headers: PAGE_HEADERS });
}

export function workerOf(version: string): string {
  const files = [`/assets/index-${version}.js`, `/assets/Room-${version}.js`];
  const keepForMs = 15 * DAY_MS;
  return workerSource(serveReturnVisits, { prefix: "poker-", version, files, keepForMs });
}

export async function deploy(browser: FakeBrowser, version: string): Promise<boolean> {
  browser.state.site = deployed(version);
  const isInstalled = await browser.install(workerOf(version));
  browser.fetched.length = 0;
  return isInstalled;
}

export async function visited(version: string): Promise<FakeBrowser> {
  const browser = fakeBrowser(deployed(version));
  await deploy(browser, version);
  return browser;
}
