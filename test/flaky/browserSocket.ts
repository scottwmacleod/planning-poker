import { CLOSED, CLOSING, newLine, OPEN } from "./line";
import type { Line } from "./line";
import type { FlakyNetwork } from "./network";

const REFUSED = 1006;

type Listener = (event: object) => void;

export class BrowserSocket {
  public readyState = 0;
  public lifespan: number;
  private lastArrival = 0;
  private readonly net: FlakyNetwork;
  private readonly line: Line;
  private readonly listeners = new Map<string, Set<Listener>>();

  public constructor(url: string, net: FlakyNetwork) {
    this.net = net;
    this.line = newLine(new URL(url).searchParams.get("_pk") ?? "", this, url);
    this.lifespan = net.lifespan;
    net.sockets.push(this);
    if (net.isRefusing) {
      this.ended(REFUSED);
      return;
    }
    this.arrive(() => {
      this.arrive(() => {
        if (this.readyState !== 0) return;
        this.readyState = OPEN;
        this.emit("open", {});
      });
      net.connect(this.line);
    });
  }

  public addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener));
  }

  public removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  public send(raw: string): void {
    this.arrive(() => {
      if (raw !== "ping") this.net.hearPage(this.line, raw);
      else if (this.line.readyState === OPEN) this.receive("pong");
    });
  }

  public close(): void {
    this.readyState = CLOSING;
    this.arrive(() => {
      this.net.disconnect(this.line);
    });
  }

  public receive(raw: string): void {
    const frame = this.net.newFrame();
    this.arrive(() => {
      if (this.readyState !== OPEN) return;
      if (raw !== "pong") this.net.shown(frame.round, raw, this.line.id);
      this.emit("message", { data: raw });
    });
  }

  public ended(code: number): void {
    this.arrive(() => {
      this.net.disconnect(this.line);
      if (this.readyState === CLOSED) return;
      this.readyState = CLOSED;
      this.emit("close", { code, reason: "ended" });
    });
  }

  private emit(type: string, event: object): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ type, ...event });
  }

  private arrive(run: () => void): void {
    this.lastArrival = Math.max(this.lastArrival, Date.now() + this.net.delay);
    setTimeout(() => {
      if (this.lifespan === 0) return;
      this.lifespan -= 1;
      run();
    }, this.lastArrival - Date.now());
  }
}
