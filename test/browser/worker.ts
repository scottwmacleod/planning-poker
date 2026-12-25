import type { PageNews } from "../../src/returnVisitWorker";

const ORIGIN = "https://poker.test";

type Listener = (event: object) => void;
export type Site = (path: string, cache?: RequestCache) => Response;

interface Tab {
  id: string;
  url: string;
  visibilityState: DocumentVisibilityState;
  loads: number;
  shown: string;
  navigate: (url: string) => Promise<void>;
}

interface MemoryCaches {
  saved: Map<string, Map<string, Response>>;
  state: { isFull: boolean; isBlocked: boolean };
  api: object;
}

export interface FakeBrowser {
  saved: MemoryCaches["saved"];
  storage: MemoryCaches["state"];
  fetched: string[];
  state: { site: Site; isRegistered: boolean };
  install: (source: string) => Promise<boolean>;
  request: (path: string, options?: Partial<Request>) => Promise<Response | null>;
  open: (path: string, options?: Partial<Request>) => Promise<string | null>;
  savedFiles: () => string[];
  visit: (path: string, visibilityState?: DocumentVisibilityState) => Promise<Tab>;
  hear: (tab: Tab, news: PageNews | "stopped") => Promise<void>;
}

function memoryCaches(): MemoryCaches {
  const saved: MemoryCaches["saved"] = new Map();
  const state = { isFull: false, isBlocked: false };

  async function ready() {
    await Promise.resolve();
    if (state.isBlocked) throw new Error("Storage is blocked");
  }

  const api = {
    async open(name: string) {
      await ready();
      const files = saved.get(name) ?? new Map<string, Response>();
      saved.set(name, files);
      return {
        async put(path: string, response: Response) {
          await ready();
          if (state.isFull && files.size > 0) throw new Error("Storage is full");
          files.set(path, response);
        },
        async delete(path: string) {
          await ready();
          return files.delete(path);
        },
      };
    },
    async match(path: string, { cacheName }: { cacheName?: string }) {
      await ready();
      const places = cacheName === undefined ? [...saved.values()] : [saved.get(cacheName)];
      return places
        .find((files) => files?.has(path) === true)
        ?.get(path)
        ?.clone();
    },
    async keys() {
      await ready();
      return [...saved.keys()];
    },
    async delete(name: string) {
      await ready();
      return saved.delete(name);
    },
  };
  return { saved, state, api };
}

async function dispatch(listener: Listener | undefined, event: object = {}): Promise<void> {
  const work: Promise<unknown>[] = [];
  const waitUntil = (promise: Promise<unknown>) => {
    work.push(promise);
  };
  listener?.({ ...event, waitUntil });
  await Promise.all(work);
}

async function run(source: string, self: object): Promise<void> {
  Reflect.set(globalThis, "fakeWorkerScope", self);
  const code = `const self = globalThis.fakeWorkerScope; ${source}`;
  await import(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
}

export function fakeBrowser(site: Site): FakeBrowser {
  const { saved, state: storage, api } = memoryCaches();
  const fetched: string[] = [];
  const state = { site, isRegistered: true };
  const tabs = new Map<string, Tab>();
  let active = new Map<string, Listener>();

  async function install(source: string) {
    const listeners = new Map<string, Listener>();
    active.get("updatefound")?.({});
    await run(source, {
      caches: api,
      location: { origin: ORIGIN },
      async fetch(input: Request | string, init: RequestInit = {}) {
        await Promise.resolve();
        const { pathname } = new URL(typeof input === "string" ? input : input.url, ORIGIN);
        fetched.push(pathname);
        return state.site(pathname, init.cache);
      },
      clients: {
        async get(id: string) {
          await Promise.resolve();
          return tabs.get(id);
        },
      },
      registration: {
        addEventListener(type: string, listener: Listener) {
          listeners.set(type, listener);
        },
        unregister() {
          state.isRegistered = false;
        },
      },
      skipWaiting() {
        active = listeners;
      },
      addEventListener(type: string, listener: Listener) {
        listeners.set(type, listener);
      },
    });
    try {
      await dispatch(listeners.get("install"));
    } catch {
      return false;
    }
    await dispatch(listeners.get("activate"));
    return true;
  }

  async function request(path: string, options: Partial<Request> = {}, resultingClientId = "") {
    const answers: Promise<Response>[] = [];
    const url = new URL(path, ORIGIN).href;
    const defaults = { method: "GET", mode: "cors", cache: "default", headers: new Headers() };
    const handled = dispatch(active.get("fetch"), {
      request: { ...defaults, ...options, url },
      resultingClientId,
      respondWith(answer: Promise<Response>) {
        answers.push(answer);
      },
    });
    if (resultingClientId === "") await handled;
    const [answer = null] = await Promise.all(answers);
    return answer;
  }

  async function open(path: string, options: Partial<Request> = {}) {
    const answer = await request(path, { mode: "navigate", ...options });
    return answer === null ? null : answer.text();
  }

  function savedFiles() {
    const names = Array.from(saved.values(), (files) => [...files.keys()]).flat();
    names.sort();
    return names;
  }

  async function visit(path: string, visibilityState: DocumentVisibilityState = "visible") {
    const id = `tab-${String(tabs.size)}`;
    const tab: Tab = {
      id,
      url: new URL(path, ORIGIN).href,
      visibilityState,
      loads: 0,
      shown: "",
      async navigate(url) {
        const answer = await request(url, { mode: "navigate" }, id);
        const page = answer ?? state.site(new URL(url).pathname);
        tab.shown = await page.text();
        tab.loads += 1;
      },
    };
    tabs.set(id, tab);
    await tab.navigate(tab.url);
    return tab;
  }

  async function hear(source: Tab, data: PageNews | "stopped") {
    await dispatch(active.get("message"), { source, data });
  }

  return { saved, storage, fetched, state, install, request, open, savedFiles, visit, hear };
}
