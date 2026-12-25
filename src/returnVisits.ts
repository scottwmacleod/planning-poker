export const RETURN_VISITS = { on: true };

const SITE_HOST = "planning-poker.scottmacleod.co";
const SETTLE_MS = 3000;
const CHECK_EVERY_MS = 60 * 60 * 1000;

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
  const { location, top, self } = globalThis;
  if (!isLive || location.hostname !== SITE_HOST || top !== self) return;
  if (document.readyState === "complete") startOnceSettled();
  else globalThis.addEventListener("load", startOnceSettled, { once: true });
}
