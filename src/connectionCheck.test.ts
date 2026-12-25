import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startConnectionCheck } from "./connectionCheck";
import type { ConnectionCheck } from "./connectionCheck";

const ping = vi.fn<() => void>();
const onAnswer = vi.fn<() => void>();
const onSilent = vi.fn<() => void>();
const onShown = vi.fn<(wasAway: boolean) => void>();
let check: ConnectionCheck;
let visibility: DocumentVisibilityState;

function show(next: DocumentVisibilityState): void {
  visibility = next;
  document.dispatchEvent(new Event("visibilitychange"));
}

function awayFor(ms: number): void {
  show("hidden");
  vi.advanceTimersByTime(ms);
  show("visible");
}

describe("checking the connection", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    check = startConnectionCheck({ ping, onAnswer, onSilent, onShown });
    check.opened();
  });

  afterEach(() => {
    check.stop();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it("asks a room server that doesn't answer pings once, and never calls it silent", () => {
    check.heard("{}");
    expect(check.checkNow()).toBe(false);
    show("hidden");
    show("visible");
    vi.advanceTimersByTime(120_000);
    expect(ping.mock.calls).toStrictEqual([[]]);
    expect(onSilent).not.toHaveBeenCalled();
  });

  it("notices a connection that dies as soon as it opens", () => {
    vi.advanceTimersByTime(2500);
    expect(onSilent.mock.calls).toStrictEqual([[]]);
  });

  it("checks from the server's greeting, without calling it an answer", () => {
    check.heard("pong");
    check.heard("{}");
    expect(onAnswer).not.toHaveBeenCalled();
    expect(check.checkNow()).toBe(true);
    check.heard("pong");
    expect(onAnswer.mock.calls).toStrictEqual([[]]);
  });

  describe("once the server has answered a ping", () => {
    beforeEach(() => {
      check.heard("pong");
      onAnswer.mockClear();
    });

    it("asks every 5 seconds", () => {
      for (let i = 0; i < 4; i++) {
        vi.advanceTimersByTime(5000);
        check.heard("pong");
      }
      expect(ping).toHaveBeenCalledTimes(5);
      expect(onSilent).not.toHaveBeenCalled();
    });

    it("notices a quiet connection within 7.5 seconds", () => {
      vi.advanceTimersByTime(7499);
      expect(onSilent).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onSilent.mock.calls).toStrictEqual([[]]);
    });

    it("counts the 2.5 seconds from the first unanswered check", () => {
      check.checkNow();
      vi.advanceTimersByTime(2000);
      check.checkNow();
      vi.advanceTimersByTime(500);
      expect(onSilent.mock.calls).toStrictEqual([[]]);
    });

    it("takes any message as a sign of life", () => {
      check.checkNow();
      vi.advanceTimersByTime(2000);
      check.heard("{}");
      vi.advanceTimersByTime(2500);
      expect(onSilent).not.toHaveBeenCalled();
    });

    it("isn't misled later by an answer that never came", () => {
      check.checkNow();
      check.checkNow();
      check.heard("pong");
      expect(onAnswer.mock.calls).toStrictEqual([[]]);
      vi.advanceTimersByTime(2500);
      expect(onSilent).not.toHaveBeenCalled();
    });

    it("stops while the tab is hidden, and asks at once when it's shown", () => {
      check.checkNow();
      show("hidden");
      vi.advanceTimersByTime(60_000);
      expect(ping).toHaveBeenCalledTimes(2);
      expect(onSilent).not.toHaveBeenCalled();
      show("visible");
      expect(ping).toHaveBeenCalledTimes(3);
      vi.advanceTimersByTime(2500);
      expect(onSilent.mock.calls).toStrictEqual([[]]);
    });

    it("says whether you were away for more than 30 seconds", () => {
      awayFor(30_000);
      awayFor(30_001);
      awayFor(1000);
      show("visible");
      expect(onShown.mock.calls).toStrictEqual([[false], [true], [false], [false]]);
    });

    it("counts a tab that opened in the background as away", () => {
      check.stop();
      visibility = "hidden";
      check = startConnectionCheck({ ping, onAnswer, onSilent, onShown });
      vi.advanceTimersByTime(30_001);
      show("visible");
      expect(onShown.mock.calls).toStrictEqual([[true]]);
    });

    it("stops while the browser is offline", () => {
      check.checkNow();
      const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      globalThis.dispatchEvent(new Event("offline"));
      vi.advanceTimersByTime(60_000);
      expect(ping).toHaveBeenCalledTimes(2);
      expect(onSilent).not.toHaveBeenCalled();
      onLine.mockRestore();
    });

    it("stops when the connection closes, until a new one answers", () => {
      check.checkNow();
      check.closed();
      vi.advanceTimersByTime(60_000);
      expect(ping).toHaveBeenCalledTimes(2);
      expect(onSilent).not.toHaveBeenCalled();
      check.opened();
      check.heard("pong");
      expect(check.checkNow()).toBe(true);
    });

    it("stops when the page leaves the room", () => {
      check.checkNow();
      check.stop();
      vi.advanceTimersByTime(60_000);
      expect(ping).toHaveBeenCalledTimes(2);
      expect(onSilent).not.toHaveBeenCalled();
    });
  });
});
