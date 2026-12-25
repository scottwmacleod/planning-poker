interface WorkerEvent {
  waitUntil: (work: Promise<unknown>) => void;
}

interface PageRequestEvent extends WorkerEvent {
  request: Request & { isReloadNavigation?: boolean };
  resultingClientId?: string;
  respondWith: (response: Promise<Response>) => void;
}

interface OpenPage {
  id: string;
  url: string;
  visibilityState: DocumentVisibilityState;
  navigate: (url: string) => Promise<unknown>;
}

interface PageNewsEvent extends WorkerEvent {
  data: PageNews | "stopped";
  source: OpenPage;
}

export type PageNews = "started" | { crashedAt: string; script: string };

export interface WorkerScope {
  caches: CacheStorage;
  clients: { get: (id: string) => Promise<OpenPage | undefined> };
  fetch: (input: Request | string, init?: RequestInit) => Promise<Response>;
  location: { origin: string };
  registration: {
    unregister: () => Promise<boolean>;
    addEventListener: (type: "updatefound", listener: () => void) => void;
  };
  skipWaiting: () => Promise<void>;
  addEventListener: ((
    type: "activate" | "install",
    listener: (event: WorkerEvent) => void,
  ) => void) &
    ((type: "fetch", listener: (event: PageRequestEvent) => void) => void) &
    ((type: "message", listener: (event: PageNewsEvent) => void) => void);
}

export interface Build {
  prefix: string;
  version: string;
  files: string[];
  keepForMs: number;
}

export function serveReturnVisits(scope: WorkerScope, build: Build): void {
  const { caches } = scope;
  const cacheName = build.prefix + build.version;
  const savedAt = "x-saved-at";
  const openedAfterCrash = "x-opened-after-crash";
  const startWithinMs = 10_000;
  const starting = new Map<string, (hasStarted: boolean) => void>();

  async function pageToSave(response: Response) {
    const html = await response.text();
    const named = html.match(/\/assets\/[\w.-]+/gu) ?? [];
    const isThisBuild = named.length > 0 && named.every((file) => build.files.includes(file));
    if (!response.ok || !isThisBuild) throw new Error("Not this build's page");
    const headers = new Headers(response.headers);
    headers.delete("content-encoding");
    headers.delete("content-length");
    headers.set(savedAt, String(Date.now()));
    return new Response(html, { headers });
  }

  async function fetchPage() {
    const response = await scope.fetch("/", { cache: "reload" });
    return pageToSave(response);
  }

  async function fetchFile(file: string, cache: RequestCache): Promise<Response | null> {
    const response = await scope.fetch(file, { cache });
    const type = response.headers.get("content-type") ?? "text/html";
    return response.ok && !type.startsWith("text/html") ? response : null;
  }

  async function fileToSave(file: string) {
    const response = (await fetchFile(file, "default")) ?? (await fetchFile(file, "reload"));
    if (response === null) throw new Error(`Can't save ${file}`);
    return response;
  }

  async function olderBuilds() {
    const names = await caches.keys();
    return names.filter((name) => name.startsWith(build.prefix) && name !== cacheName);
  }

  async function forgetOldPages() {
    const names = await olderBuilds();
    await Promise.all(
      names.map(async (name) => {
        const cache = await caches.open(name);
        await cache.delete("/");
      }),
    );
  }

  async function saveBuild() {
    const [page, ...files] = await Promise.all([fetchPage(), ...build.files.map(fileToSave)]);
    await forgetOldPages();
    try {
      await caches.delete(cacheName);
      const cache = await caches.open(cacheName);
      await Promise.all(
        files.map(async (response, i) => {
          await cache.put(build.files[i] ?? "", response);
        }),
      );
      await cache.put("/", page);
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
    await scope.skipWaiting();
  }

  async function forgetOldBuilds() {
    const older = await olderBuilds();
    await Promise.all(
      older.slice(0, -1).map(async (name) => {
        await caches.delete(name);
      }),
    );
  }

  async function findSaved(path: string, options: MultiCacheQueryOptions) {
    try {
      const saved = await caches.match(path, { ignoreVary: true, ...options });
      return saved ?? null;
    } catch {
      return null;
    }
  }

  async function renewPage(response: Response) {
    try {
      const page = await pageToSave(response);
      const cache = await caches.open(cacheName);
      await cache.put("/", page);
      return true;
    } catch {
      return false;
    }
  }

  async function openFromNetwork(page: OpenPage, url: string) {
    const cache = await caches.open(cacheName);
    const wasSaved = await cache.delete("/");
    if (wasSaved) await page.navigate(url);
  }

  async function openAfterCrash(page: OpenPage, url: string, script: string) {
    const saved = await findSaved("/", { cacheName });
    if (saved === null) return;
    const isFromThisBuild = build.files.includes(new URL(script).pathname);
    if (isFromThisBuild || saved.headers.has(openedAfterCrash)) {
      await openFromNetwork(page, url);
      return;
    }
    const headers = new Headers(saved.headers);
    headers.set(openedAfterCrash, "yes");
    try {
      const cache = await caches.open(cacheName);
      await cache.put("/", new Response(saved.body, { headers }));
    } catch {
      await openFromNetwork(page, url);
      return;
    }
    await page.navigate(url);
  }

  async function makeSureItStarts(id: string) {
    const hasStarted = await new Promise<boolean>((resolve) => {
      starting.set(id, resolve);
      setTimeout(() => {
        resolve(false);
      }, startWithinMs);
    });
    starting.delete(id);
    if (hasStarted) return;
    const page = await scope.clients.get(id);
    if (page?.visibilityState === "visible") await openFromNetwork(page, page.url);
  }

  async function answerPage(event: PageRequestEvent) {
    const saved = await findSaved("/", { cacheName });
    if (saved === null) return scope.fetch(event.request);
    const age = Date.now() - Number(saved.headers.get(savedAt));
    if (age >= 0 && age < build.keepForMs) {
      const { resultingClientId: id = "" } = event;
      if (id !== "") event.waitUntil(makeSureItStarts(id));
      return saved;
    }
    const response = await scope.fetch(event.request);
    event.waitUntil(renewPage(response.clone()));
    return response;
  }

  async function answerFile(request: Request, path: string) {
    const saved = await findSaved(path, {});
    return saved ?? scope.fetch(request);
  }

  scope.addEventListener("install", (event) => {
    event.waitUntil(saveBuild());
  });

  scope.addEventListener("activate", (event) => {
    event.waitUntil(forgetOldBuilds());
  });

  scope.registration.addEventListener("updatefound", () => {
    for (const settle of starting.values()) settle(false);
  });

  scope.addEventListener("message", (event) => {
    const { data, source } = event;
    if (data === "started") starting.get(source.id)?.(true);
    else if (data === "stopped") event.waitUntil(openFromNetwork(source, source.url));
    else event.waitUntil(openAfterCrash(source, data.crashedAt, data.script));
  });

  scope.addEventListener("fetch", (event) => {
    const { request } = event;
    const { origin, pathname } = new URL(request.url);
    if (request.method !== "GET" || origin !== scope.location.origin) return;
    if (request.headers.has("range")) return;
    if (request.mode === "navigate") {
      const isReload =
        request.isReloadNavigation === true || ["no-cache", "reload"].includes(request.cache);
      if (!isReload && /^\/(?:room\/[^/]+\/?)?$/u.test(pathname)) {
        event.respondWith(answerPage(event));
      }
    } else if (pathname.startsWith("/assets/")) {
      event.respondWith(answerFile(request, pathname));
    }
  });
}

export function removeReturnVisits(scope: WorkerScope, { prefix }: Pick<Build, "prefix">): void {
  async function removeEverything() {
    const names = await scope.caches.keys();
    const ours = names.filter((name) => name.startsWith(prefix));
    await Promise.all(
      ours.map(async (name) => {
        await scope.caches.delete(name);
      }),
    );
    await scope.registration.unregister();
  }

  scope.addEventListener("install", (event) => {
    event.waitUntil(scope.skipWaiting());
  });

  scope.addEventListener("activate", (event) => {
    event.waitUntil(removeEverything());
  });
}

type Setup<Options> = (scope: WorkerScope, options: Options) => void;

export function workerSource<Options>(setup: Setup<Options>, options: Options): string {
  return `(${String(setup)})(self, ${JSON.stringify(options)});\n`;
}
