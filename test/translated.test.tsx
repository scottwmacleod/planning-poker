import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../src/App";
import { prefetchRoom } from "../src/roomChunk";
import { flakyNetwork } from "./flaky/browser";
import { wait } from "./flaky/clock";
import { newLine } from "./flaky/line";
import type { Line } from "./flaky/line";
import type { FlakyNetwork, RoomServer } from "./flaky/network";
import { translatePage } from "./flaky/translator";

vi.mock(import("partyserver"), () => ({
  Server: class {
    public ctx = { setWebSocketAutoResponse: vi.fn<() => void>(), waitUntil: vi.fn<() => void>() };
  },
}));

const SERVER = "../room-server/server";

async function press(name: RegExp | string): Promise<void> {
  for (const button of screen.getAllByRole("button", { name })) fireEvent.click(button);
  await wait(100);
}

async function enterName(): Promise<void> {
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Alice" } });
  await press("Enter room");
}

function pageText(): string {
  return document.body.textContent.replaceAll(/\s+/gu, " ");
}

function wordsLeftAsTheyWere(): string[] {
  const texts = document.evaluate("//body//text()[not(parent::font)]", document);
  const words: string[] = [];
  for (let node = texts.iterateNext(); node; node = texts.iterateNext()) {
    words.push(node.nodeValue ?? "");
  }
  return words;
}

describe("a page the browser is translating", () => {
  let net: FlakyNetwork;
  let stopTranslating: () => void;

  async function team(line: Line, message: object): Promise<void> {
    net.teammateSays(line, message);
    await wait(100);
  }

  async function arrives(name: string): Promise<Line> {
    const line = newLine(name);
    net.connect(line);
    await team(line, { type: "join", name, isObserver: false });
    return line;
  }

  async function leaves(line: Line): Promise<void> {
    net.disconnect(line);
    await wait(100);
  }

  beforeEach(async () => {
    const { PokerRoom } = await vi.importActual<{ PokerRoom: new () => RoomServer }>(SERVER);
    await prefetchRoom();
    localStorage.clear();
    vi.useFakeTimers();
    vi.stubGlobal("WebSocketRequestResponsePair", Array);
    net = flakyNetwork(() => new PokerRoom());
    stopTranslating = translatePage();
  });

  afterEach(() => {
    stopTranslating();
    vi.useRealTimers();
    globalThis.history.replaceState(null, "", "/");
  });

  it("stays on screen and up to date from the home page through a whole round", async () => {
    expect.assertions(75);
    function shows(...texts: string[]) {
      for (const text of texts) expect(pageText()).toContain(text);
      expect(wordsLeftAsTheyWere()).toStrictEqual([]);
    }

    render(<App />);
    await wait(100);
    shows("Estimate together, in real time");
    await press(/Create room/u);
    shows("Join room");
    await enterName();
    shows("Invite your team", "Participants (1)");
    await press("Copy link");
    shows("Copy failed");
    await wait(2100);
    shows("Copy link");

    const bob = await arrives("Bob");
    shows("0 of 2 voted", "Participants (2)", "Bob joined");
    const cat = await arrives("Cat");
    shows("0 of 3 voted", "Participants (3)");
    await press("5");
    shows("You voted 5.", "1 of 3 voted");
    await press("8");
    shows("You voted 8.");
    await press("8");
    shows("0 of 3 voted");
    await press("5");
    await press(/Flip cards/u);
    shows("Flip now? Bob and Cat haven’t voted yet.");
    await team(bob, { type: "vote", value: "1" });
    shows("Flip now? Cat hasn’t voted yet.", "2 of 3 voted");
    await leaves(cat);
    shows("Everyone’s voted, flipping now…", "Cat left", "Participants (2)");
    const dan = await arrives("Dan");
    shows("2 of 3 voted");
    await team(dan, { type: "vote", value: "5" });
    const eve = await arrives("Eve");
    await team(eve, { type: "vote", value: "5" });
    await team(await arrives("Fay"), { type: "vote", value: "5" });
    shows("Everyone’s voted, flipping now…");

    await wait(2000);
    shows("Result: 5", "Range 1–5 · 5 of 5 voted", "↓ Low", "×4", "voted 1");
    await leaves(eve);
    shows("Range 1–5 · 4 of 4 voted", "×3", "Cards revealed");
    await press("New round");
    shows("0 of 4 voted", "Voting in progress");
    await press("Undo new round");
    shows("Result: 5");
    await press("New round");

    await press("3");
    await press("T-shirt");
    shows("Switch to T-shirt? This clears 1 vote.", "Keep Fibonacci");
    await team(bob, { type: "vote", value: "3" });
    shows("This clears 2 votes.");
    await press("Switch deck");
    shows("XXL", "0 of 4 voted");
    await press("M");
    shows("You voted M.");
    await press("Observe");
    shows("0 of 3 voted", "Observing");
    await press("Vote");
    shows("0 of 4 voted");

    net.lifespan = 0;
    net.dropAll();
    await wait(1500);
    shows("Reconnecting…");
    net.lifespan = Infinity;
    await wait(6000);
    expect(pageText()).not.toContain("Reconnecting…");
    shows("Participants (4)");
    fireEvent.click(screen.getByRole("link", { name: /leave room/u }));
    await wait(100);
    shows("Or join one that exists");
  });

  it("shows why you can't get in, and lets you in once you can", async () => {
    expect.assertions(3);
    globalThis.history.replaceState(null, "", "/room/somewhere");
    net.lifespan = 0;
    render(<App />);
    await enterName();
    expect(pageText()).toContain("Connecting…");
    await wait(8100);
    expect(pageText()).toContain("Can’t reach this room.");
    net.lifespan = Infinity;
    await press("Try again");
    await wait(1000);
    expect(pageText()).toContain("Participants (1)");
  });

  it("says the room is full", async () => {
    expect.assertions(2);
    globalThis.history.replaceState(null, "", "/room/busy");
    for (let count = 0; count < 50; count += 1) net.connect(newLine(`person ${count}`));
    render(<App />);
    await enterName();
    await wait(1000);
    expect(pageText()).toContain("This room is full.");
    await press("Start a new room");
    expect(pageText()).toContain("Or join one that exists");
  });
});
