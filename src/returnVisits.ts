import type { PageNews } from "./returnVisitWorker";

export const RETURN_VISITS = { on: true };

const SITE_HOST = "planning-poker.scottmacleod.co";
const SETTLE_MS = 3000;
const CHECK_EVERY_MS = 60 * 60 * 1000;

const openVersion = { isOutdated: false };

function tellWorker(news: PageNews) {
  if ("serviceWorker" in navigator) navigator.serviceWorker.controller?.postMessage(news);
}

export function reportCrash(): void {
  tellWorker({ crashedAt: globalThis.location.href, script: import.meta.url });
}

function noticeNewVersion() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    openVersion.isOutdated = true;
  });
}

export function reloadIfOutdated(): boolean {
  const canReload = openVersion.isOutdated && navigator.onLine;
  if (canReload) globalThis.location.reload();
  return canReload;
}

async function saveLatestBuild() {
  try {
    const registration = await navigator.serviceWorker.register("/sw.js");
    if (registration.active) await registration.update();
    return true;
  } catch {
    return false;
  }
}

async function removeSavedBuilds() {
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration?.unregister();
    const names = await caches.keys();
    await Promise.all(
      names.map(async (name) => {
        await caches.delete(name);
      }),
    );
    return true;
  } catch {
    return false;
  }
}

function startOnceSettled() {
  let checkedAt = 0;

  function check() {
    if (document.visibilityState !== "visible" || Date.now() - checkedAt < CHECK_EVERY_MS) return;
    checkedAt = Date.now();
    void saveLatestBuild();
  }

  setTimeout(() => {
    if (!RETURN_VISITS.on) {
      void removeSavedBuilds();
      return;
    }
    check();
    document.addEventListener("visibilitychange", check);
  }, SETTLE_MS);
}

export function startReturnVisits(isLive: boolean): void {
  tellWorker("started");
  noticeNewVersion();
  const { location, top, self } = globalThis;
  if (!isLive || location.hostname !== SITE_HOST || top !== self) return;
  if (document.readyState === "complete") startOnceSettled();
  else globalThis.addEventListener("load", startOnceSettled, { once: true });
}
