import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ClientMessage, Participant, RoomState } from "../../lib/types";
import { expectNoAxeViolations } from "../../test/axe";
import { rememberNewRoom } from "../newRoom";

const goHome = vi.hoisted(() => vi.fn());
vi.mock("../navigation", async (original) => ({
  ...(await original<typeof import("../navigation")>()),
  navigate: goHome,
}));

import RoomPage from "./Room";

const { FakeSocket, sockets } = vi.hoisted(() => {
  const sockets: InstanceType<typeof FakeSocket>[] = [];

  class FakeSocket {
    id: string;
    sent: ClientMessage[] = [];
    closed = false;
    public readyState = 0;
    private listeners: Record<string, ((e: unknown) => void)[]> = {};

    constructor(
      public options: {
        host: string;
        room: string;
        id?: string;
        minReconnectionDelay?: number;
        maxReconnectionDelay?: number;
      },
    ) {
      this.id = options.id ?? "me";
      sockets.push(this);
    }

    addEventListener(type: string, fn: (e: unknown) => void) {
      this.listeners[type] ??= [];
      this.listeners[type].push(fn);
    }

    public removeEventListener(type: string, fn: (e: unknown) => void) {
      const listeners = this.listeners[type] ?? [];
      if (listeners.includes(fn)) listeners.splice(listeners.indexOf(fn), 1);
    }

    send(raw: string) {
      if (raw === "ping") return;
      this.sent.push(JSON.parse(raw));
    }

    close() {
      this.closed = true;
    }

    public reconnects = 0;

    public reconnect() {
      this.reconnects += 1;
    }

    open() {
      this.listeners.open?.forEach((fn) => {
        fn({});
      });
    }

    serverClose(code: number) {
      this.listeners.close?.forEach((fn) => {
        fn({ code });
      });
    }

    receive(data: unknown) {
      this.listeners.message?.forEach((fn) => {
        fn({ data: JSON.stringify(data) });
      });
    }

    public pong() {
      for (const fn of this.listeners.message ?? []) fn({ data: "pong" });
    }
  }

  return { FakeSocket, sockets };
});

vi.mock("partysocket", () => ({ PartySocket: FakeSocket }));

function me(overrides: Partial<Participant> = {}): Participant {
  return { id: "me", name: "Alice", isObserver: false, vote: null, ...overrides };
}

function state(overrides: Partial<RoomState> = {}): RoomState & { type: "state" } {
  return {
    type: "state",
    participants: { me: me() },
    phase: "voting",
    deck: "fibonacci",
    lastRound: null,
    topic: "",
    round: 0,
    ...overrides,
  };
}

function socket() {
  const live = sockets.filter((s) => !s.closed);
  expect(live).toHaveLength(1);
  return live[0]!;
}

function sentOf(type: ClientMessage["type"]) {
  return socket().sent.filter((m) => m.type === type);
}

const observerState = () => state({ participants: { me: me({ isObserver: true }) } });

async function renameTo(user: ReturnType<typeof userEvent.setup>, keys: string) {
  await user.click(screen.getByRole("button", { name: /edit your name/i }));
  const input = screen.getByRole("textbox", { name: "Your name" });
  await user.clear(input);
  await user.type(input, keys);
}

async function renderInRoom(roomState = state(), { invitePassed = true } = {}) {
  localStorage.setItem("poker-name", "Alice");
  if (invitePassed) sessionStorage.setItem("poker-invite-skipped:abc123", "true");
  render(<RoomPage id="abc123" />);
  await act(async () => {
    socket().open();
    socket().receive(roomState);
  });
}

function comeBackOnline() {
  act(() => {
    globalThis.dispatchEvent(new Event("offline"));
    globalThis.dispatchEvent(new Event("online"));
  });
}

function expectReplaced(first: InstanceType<typeof FakeSocket>) {
  expect(first.closed).toBe(true);
  expect(first.reconnects).toBe(0);
  expect(sockets).toHaveLength(2);
  const replacement = socket();
  expect(replacement).not.toBe(first);
  expect(replacement.options).toStrictEqual({ ...first.options, id: first.id });
  return replacement;
}

async function dropConnection() {
  vi.useFakeTimers();
  await renderInRoom();
  act(() => {
    socket().serverClose(1006);
  });
}

function leaveAndComeBack() {
  const visibility = vi.spyOn(document, "visibilityState", "get");
  act(() => {
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(60_000);
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

async function comeBackToOpenRoom() {
  vi.useFakeTimers();
  await renderInRoom();
  const first = socket();
  first.readyState = WebSocket.OPEN;
  act(() => {
    first.pong();
  });
  leaveAndComeBack();
  expect(sockets).toHaveLength(2);
  return { first, spare: sockets[1]! };
}

function isPaused(): boolean {
  return screen.getByRole("button", { name: "5" }).closest("[inert]") !== null;
}

function card(name: string) {
  return within(screen.getByRole("group", { name: "Cards" })).getByRole("button", { name });
}

const capture = vi.fn<(event: string, properties?: Record<string, unknown>) => void>();

function eventsSent(name: string) {
  return capture.mock.calls.filter(([event]) => event === name);
}

function votesSent() {
  return socket().sent.flatMap((message) => {
    if (message.type === "vote") return [message.value];
    return message.type === "unvote" ? ["taken back"] : [];
  });
}

function press(key: string, options: KeyboardEventInit = {}) {
  fireEvent.keyDown(document.body, { key, ...options });
}

function expectPicked(...cards: string[]) {
  const group = screen.getByRole("group", { name: "Cards" });
  const pressed = [...group.querySelectorAll('[aria-pressed="true"]')];
  expect(pressed.map((button) => button.textContent.replace("+", ""))).toStrictEqual(cards);
}

function tap(name: string) {
  fireEvent.click(card(name));
}

async function tapInSilence() {
  vi.useFakeTimers();
  await renderInRoom();
  const quiet = socket();
  act(() => {
    quiet.pong();
  });
  tap("5");
  act(() => {
    vi.advanceTimersByTime(2500);
  });
  expect(sockets).toHaveLength(2);
  return { quiet, spare: sockets[1]! };
}

async function renderAlone() {
  await renderInRoom(state(), { invitePassed: false });
}

function renderNewRoom({ name = "Alice", invitePassed = true } = {}) {
  const id = crypto.randomUUID();
  if (name) localStorage.setItem("poker-name", name);
  if (invitePassed) sessionStorage.setItem(`poker-invite-skipped:${id}`, "true");
  rememberNewRoom(id);
  const page = render(<RoomPage id={id} />);
  return { id, self: socket().id, ...page };
}

function answerWith(
  self: string,
  overrides: Partial<Participant> = {},
  { participants = {}, ...room }: Partial<RoomState> = {},
) {
  act(() => {
    socket().receive(
      state({
        round: 700,
        ...room,
        participants: { ...participants, [self]: me({ id: self, ...overrides }) },
      }),
    );
  });
}

function clickButton(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function focus(name: string) {
  act(() => {
    screen.getByRole("button", { name }).focus();
  });
}

function serverSays(room: RoomState) {
  act(() => {
    socket().receive(room);
  });
}

function announced() {
  return screen.getByText(/^(?:Cards revealed|Voting in progress)$/u).textContent;
}

function blocked(): never {
  throw new DOMException("Access is denied for this document.", "SecurityError");
}

beforeEach(() => {
  sockets.length = 0;
  localStorage.clear();
  sessionStorage.clear();
});

describe("RoomPage", () => {
  describe("room server host", () => {
    afterEach(() => vi.unstubAllEnvs());

    function connectedHost() {
      localStorage.setItem("poker-name", "Alice");
      render(<RoomPage id="abc123" />);
      return socket().options.host;
    }

    it("uses NEXT_PUBLIC_ROOM_SERVER_HOST", () => {
      vi.stubEnv("NEXT_PUBLIC_ROOM_SERVER_HOST", "rooms.example.dev");
      vi.stubEnv("NEXT_PUBLIC_PARTYKIT_HOST", "old.example.dev");
      expect(connectedHost()).toBe("rooms.example.dev");
    });

    it("falls back to the old NEXT_PUBLIC_PARTYKIT_HOST while it is still set", () => {
      vi.stubEnv("NEXT_PUBLIC_ROOM_SERVER_HOST", undefined);
      vi.stubEnv("NEXT_PUBLIC_PARTYKIT_HOST", "old.example.dev");
      expect(connectedHost()).toBe("old.example.dev");
    });
  });

  describe("joining", () => {
    afterEach(() => vi.useRealTimers());

    it("says which room you are joining", () => {
      expect.hasAssertions();
      render(<RoomPage id="abc123" />);
      expect(screen.getByRole("heading", { name: "Join room abc123" })).toBeInTheDocument();
    });

    it("lets the browser fill the name as a nickname", () => {
      render(<RoomPage id="abc123" />);
      const field = screen.getByLabelText("Your name");
      expect(field).toHaveAttribute("autocomplete", "nickname");
      expect(field).toHaveAttribute("enterkeyhint", "go");
    });

    it("saves the name and observer choice, then sends join", async () => {
      const user = userEvent.setup();
      render(<RoomPage id="abc123" />);

      await user.type(screen.getByLabelText("Your name"), "  Bob  ");
      await user.click(screen.getByRole("checkbox", { name: /just observing/i }));
      await user.click(screen.getByRole("button", { name: "Enter room" }));

      expect(localStorage.getItem("poker-name")).toBe("Bob");
      expect(localStorage.getItem("poker-observer")).toBe("true");

      act(() => socket().open());
      expect(socket().sent).toStrictEqual([{ type: "join", name: "Bob", isObserver: true }]);
    });

    it("does not let you join with a blank name", async () => {
      const user = userEvent.setup();
      render(<RoomPage id="abc123" />);
      act(() => {
        socket().open();
      });

      await user.type(screen.getByLabelText("Your name"), "   ");

      expect(screen.getByRole("button", { name: "Enter room" })).toBeDisabled();
      expect(socket().sent).toStrictEqual([]);
    });

    it("treats a stored blank name as no name and sends no join", () => {
      localStorage.setItem("poker-name", "");
      render(<RoomPage id="abc123" />);
      act(() => {
        socket().open();
      });
      expect(screen.getByRole("heading", { name: /^Join room/u })).toBeInTheDocument();
      expect(socket().sent).toStrictEqual([]);
    });

    it("connects while you type your name, then joins on the open connection", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      render(<RoomPage id="abc123" />);
      expect(sockets).toHaveLength(1);
      expect(socket().options.room).toBe("abc123");
      act(() => {
        socket().open();
      });

      await user.type(screen.getByLabelText("Your name"), "Bob");
      expect(socket().sent).toStrictEqual([]);

      await user.click(screen.getByRole("button", { name: "Enter room" }));
      expect(sockets).toHaveLength(1);
      expect(socket().sent).toStrictEqual([{ type: "join", name: "Bob", isObserver: false }]);
    });

    it("doesn't say the room is unreachable while you are still typing your name", () => {
      expect.hasAssertions();
      vi.useFakeTimers();
      render(<RoomPage id="abc123" />);
      act(() => {
        vi.advanceTimersByTime(20_000);
      });
      expect(screen.queryByText(/Can’t reach this room/u)).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Bob" } });
      fireEvent.click(screen.getByRole("button", { name: "Enter room" }));
      act(() => {
        vi.advanceTimersByTime(7900);
      });
      expect(screen.getByRole("status")).toHaveTextContent("Connecting…");
    });

    it("still knows an observer whose choice was stored under the old name", () => {
      localStorage.setItem("poker-name", "Alice");
      localStorage.setItem("poker-spectator", "true");
      render(<RoomPage id="abc123" />);
      act(() => {
        socket().open();
      });
      expect(socket().sent).toStrictEqual([{ type: "join", name: "Alice", isObserver: true }]);
    });

    it("goes by the new setting when both are stored", () => {
      localStorage.setItem("poker-name", "Alice");
      localStorage.setItem("poker-spectator", "true");
      localStorage.setItem("poker-observer", "false");
      render(<RoomPage id="abc123" />);
      act(() => {
        socket().open();
      });
      expect(socket().sent).toStrictEqual([{ type: "join", name: "Alice", isObserver: false }]);
    });

    it("connects straight away with a stored name and shows connecting… until the first state", async () => {
      localStorage.setItem("poker-name", "Alice");
      localStorage.setItem("poker-observer", "true");
      render(<RoomPage id="abc123" />);

      expect(screen.queryByRole("heading", { name: /^Join room/u })).not.toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent("Connecting…");

      act(() => socket().open());
      expect(socket().sent).toStrictEqual([{ type: "join", name: "Alice", isObserver: true }]);
      expect(screen.getByRole("status")).toHaveTextContent("Connecting…");

      act(() => socket().receive(observerState()));
      expect(screen.queryByText("Connecting…")).not.toBeInTheDocument();
      expect(screen.getByText("abc123")).toBeInTheDocument();
    });

    const bob = { id: "bob", name: "Bob", isObserver: false, vote: null };

    it("shows the room with you in it from the first state, and changes nothing when the room answers", () => {
      expect.assertions(9);
      localStorage.setItem("poker-name", "Alice");
      const { container } = render(<RoomPage id="abc123" />);
      act(() => {
        socket().open();
        socket().receive(state({ participants: { bob } }));
      });
      expect(screen.queryByText("Connecting…")).not.toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Participants (2)" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /edit your name/iu })).toBeInTheDocument();
      act(() => {
        card("5").focus();
      });
      const before = container.innerHTML;

      act(() => {
        socket().receive(state({ participants: { bob, me: me() } }));
      });
      expect(container.innerHTML).toBe(before);
      expect(card("5")).toHaveFocus();
      expect(screen.getByRole("log")).toBeEmptyDOMElement();
    });

    it("shows the latest room the moment you enter your name", () => {
      expect.assertions(7);
      render(<RoomPage id="abc123" />);
      act(() => {
        socket().open();
        socket().receive(state({ participants: {} }));
        socket().receive(state({ participants: { bob } }));
      });
      fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Alice" } });
      fireEvent.click(screen.getByRole("checkbox", { name: /just observing/iu }));
      fireEvent.click(screen.getByRole("button", { name: "Enter room" }));
      expect(screen.getByRole("heading", { name: "Participants (2)" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Observe" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(sentOf("join")).toHaveLength(1);
    });

    it("waits for the room again if the connection drops while you type your name", () => {
      expect.assertions(4);
      render(<RoomPage id="abc123" />);
      act(() => {
        socket().open();
        socket().receive(state({ participants: { bob } }));
        socket().serverClose(1006);
      });
      fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Alice" } });
      fireEvent.click(screen.getByRole("button", { name: "Enter room" }));
      expect(screen.getByRole("status")).toHaveTextContent("Connecting…");
    });

    it("says who joined while you were arriving, but not that you did", () => {
      expect.assertions(5);
      localStorage.setItem("poker-name", "Alice");
      render(<RoomPage id="abc123" />);
      act(() => {
        socket().open();
        socket().receive(state({ participants: {} }));
      });
      act(() => {
        socket().receive(state({ participants: { bob } }));
      });
      act(() => {
        socket().receive(state({ participants: { bob, me: me() } }));
      });
      expect(screen.getByRole("log")).toHaveTextContent(/^Bob joined$/u);
    });

    it("doesn't flip your name back and forth when you change it before the room has heard you join", async () => {
      expect.assertions(4);
      const user = userEvent.setup();
      await renderInRoom(state({ participants: { bob } }));
      await renameTo(user, "Carol{Enter}");
      const shown = screen.getByRole("button", { name: /edit your name/iu }).textContent;
      act(() => {
        socket().receive(state({ participants: { bob: { ...bob, vote: "hidden" } } }));
      });
      expect(screen.getByRole("button", { name: /edit your name/iu })).toHaveTextContent(shown);
    });

    it("says the room can't be reached if it never answers, though its first state came", () => {
      expect.assertions(3);
      vi.useFakeTimers();
      localStorage.setItem("poker-name", "Alice");
      render(<RoomPage id="abc123" />);
      act(() => {
        socket().open();
        socket().receive(state({ participants: { bob } }));
        vi.advanceTimersByTime(8000);
      });
      expect(screen.getByText(/Can’t reach this room/u)).toBeInTheDocument();
    });
  });

  describe("a room you've just created", () => {
    const bob = { bob: { id: "bob", name: "Bob", isObserver: false, vote: null } };

    afterEach(() => {
      vi.useRealTimers();
    });

    it("has you in the room on the very first render", () => {
      expect.hasAssertions();
      localStorage.setItem("poker-name", "Alice");
      rememberNewRoom("first-render");
      expect(renderToString(<RoomPage id="first-render" />)).toContain("Participants (");
    });

    it("shows the room with you in it, and changes nothing when the room answers", () => {
      expect.hasAssertions();
      const { container, self } = renderNewRoom({ invitePassed: false });
      expect(screen.queryByText("Connecting…")).not.toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Invite your team" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Participants (1)" })).toBeInTheDocument();
      const start = screen.getByRole("button", { name: "Start voting on my own" });
      start.focus();
      const before = container.innerHTML;

      act(() => {
        socket().open();
      });
      answerWith(self);
      expect(container.innerHTML).toBe(before);
      expect(start).toHaveFocus();
    });

    it("sends a card tapped before the room answers once, in the room's own round", () => {
      expect.hasAssertions();
      const { self } = renderNewRoom();
      const five = card("5");
      five.focus();
      tap("5");
      expect(five).toHaveAttribute("aria-pressed", "true");
      expect(socket().sent).toStrictEqual([]);
      act(() => {
        socket().open();
      });
      expect(socket().sent).toStrictEqual([{ type: "join", name: "Alice", isObserver: false }]);

      answerWith(self);
      expect(five).toHaveAttribute("aria-pressed", "true");
      expect(five).toHaveFocus();
      expect(sentOf("vote")).toStrictEqual([{ type: "vote", value: "5", round: 700 }]);
      answerWith(self, { vote: "5" });
      expect(sentOf("vote")).toHaveLength(1);
    });

    it("sends a card tapped between joining and the room's answer", () => {
      expect.hasAssertions();
      const { self } = renderNewRoom();
      act(() => {
        socket().open();
      });
      tap("3");
      tap("3");
      tap("8");
      expect(sentOf("vote")).toStrictEqual([]);
      answerWith(self);
      expect(sentOf("vote")).toStrictEqual([{ type: "vote", value: "8", round: 700 }]);
      expect(sentOf("unvote")).toStrictEqual([]);
    });

    it("sends nothing for a card you took back", () => {
      expect.hasAssertions();
      const { self } = renderNewRoom();
      tap("5");
      tap("5");
      act(() => {
        socket().open();
      });
      answerWith(self);
      expect(socket().sent).toStrictEqual([{ type: "join", name: "Alice", isObserver: false }]);
      expect(card("5")).toHaveAttribute("aria-pressed", "false");
    });

    it("keeps your card through a first connection that fails, and sends it once", () => {
      expect.hasAssertions();
      vi.useFakeTimers();
      const { self } = renderNewRoom();
      tap("5");
      act(() => {
        socket().serverClose(1006);
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
      expect(card("5")).toHaveAttribute("aria-pressed", "true");
      act(() => {
        socket().open();
      });
      answerWith(self);
      expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
      expect(sentOf("vote")).toHaveLength(1);
    });

    it("keeps a new name, role and round name", () => {
      expect.hasAssertions();
      vi.useFakeTimers();
      const { self } = renderNewRoom();
      act(() => {
        socket().open();
      });
      fireEvent.click(screen.getByRole("button", { name: /edit your name/iu }));
      const name = screen.getByRole("textbox", { name: "Your name" });
      fireEvent.change(name, { target: { value: "Alicia" } });
      fireEvent.blur(name);
      const roundName = screen.getByRole("textbox", { name: "Round name" });
      fireEvent.change(roundName, { target: { value: "Login page" } });
      fireEvent.blur(roundName);
      fireEvent.click(screen.getByRole("button", { name: "Observe" }));
      answerWith(self);
      expect(socket().sent.slice(1)).toStrictEqual([
        { type: "rename", name: "Alicia" },
        { type: "setObserver", isObserver: true },
        { type: "setTopic", topic: "Login page" },
      ]);
      expect(screen.getByRole("button", { name: /^Alicia/u })).toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Round name" })).toHaveValue("Login page");
      expect(screen.getByRole("button", { name: "Observe" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    });

    it("sends your card, then the flip, once the room answers", () => {
      expect.hasAssertions();
      const { self } = renderNewRoom();
      tap("5");
      fireEvent.click(screen.getByRole("button", { name: /^Flip cards/u }));
      act(() => {
        socket().open();
      });
      answerWith(self);
      expect(socket().sent.slice(1)).toStrictEqual([
        { type: "vote", value: "5", round: 700 },
        { type: "reveal", round: 700 },
      ]);
    });

    it("drops the flip when a deck change has cleared your card", () => {
      expect.hasAssertions();
      const { self } = renderNewRoom();
      fireEvent.click(screen.getByRole("button", { name: "T-shirt" }));
      fireEvent.click(screen.getByRole("button", { name: "T-shirt" }));
      tap("5");
      fireEvent.click(screen.getByRole("button", { name: /^Flip cards/u }));
      act(() => {
        socket().open();
      });
      answerWith(self);
      expect(socket().sent.slice(1)).toStrictEqual([
        { type: "vote", value: "5", round: 700 },
        { type: "changeDeck", deck: "tshirt", round: 700 },
      ]);
    });

    it("drops your card and flip when a teammate got there first", () => {
      expect.hasAssertions();
      const { self } = renderNewRoom();
      tap("5");
      fireEvent.click(screen.getByRole("button", { name: /^Flip cards/u }));
      act(() => {
        socket().open();
        socket().receive(state({ participants: bob, topic: "Login page" }));
      });
      expect(card("5")).toHaveAttribute("aria-pressed", "true");
      answerWith(self, {}, { participants: bob, topic: "Login page" });
      expect(socket().sent.slice(1)).toStrictEqual([]);
      expect(card("5")).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByRole("textbox", { name: "Round name" })).toHaveValue("Login page");
      expect(screen.getByRole("log")).toHaveTextContent("Bob joined");
      expect(screen.getByText("0", { selector: "span" }).parentElement).toHaveTextContent(
        "0 of 2 voted",
      );
    });

    it("drops a flip when you take your card back", () => {
      expect.hasAssertions();
      const { self } = renderNewRoom();
      tap("5");
      fireEvent.click(screen.getByRole("button", { name: /^Flip cards/u }));
      tap("5");
      act(() => {
        socket().open();
      });
      answerWith(self);
      expect(socket().sent.slice(1)).toStrictEqual([]);
    });

    it("drops a flip when you start observing after it", () => {
      expect.hasAssertions();
      const { self } = renderNewRoom();
      tap("5");
      fireEvent.click(screen.getByRole("button", { name: /^Flip cards/u }));
      fireEvent.click(screen.getByRole("button", { name: "Observe" }));
      act(() => {
        socket().open();
      });
      answerWith(self);
      expect(socket().sent.slice(1)).toStrictEqual([{ type: "setObserver", isObserver: true }]);
    });

    it("asks for a name first, then shows the room as soon as you enter it", async () => {
      expect.hasAssertions();
      const { container } = renderNewRoom({ name: "" });
      const added: (string | null)[] = [];
      const watcher = new MutationObserver((changes) => {
        for (const { addedNodes } of changes) {
          for (const node of addedNodes) added.push(node.textContent);
        }
      });
      watcher.observe(container, { childList: true, subtree: true });
      expect(screen.getByRole("heading", { name: /^Join room/u })).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Bea" } });
      fireEvent.click(screen.getByRole("checkbox", { name: /just observing/iu }));
      fireEvent.click(screen.getByRole("button", { name: "Enter room" }));
      await Promise.resolve();
      watcher.disconnect();
      expect(added).not.toContain("Connecting…");
      expect(screen.getByRole("button", { name: /^Bea/u })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Observe" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(screen.queryByRole("group", { name: "Cards" })).not.toBeInTheDocument();
    });

    it("says the room is full when it is", () => {
      expect.hasAssertions();
      renderNewRoom();
      act(() => {
        socket().serverClose(4000);
      });
      expect(screen.getByRole("status")).toHaveTextContent("This room is full.");
    });

    it("says the room can't be reached after 8 seconds, then keeps your card on try again", () => {
      expect.hasAssertions();
      vi.useFakeTimers();
      const { self } = renderNewRoom();
      tap("5");
      act(() => {
        vi.advanceTimersByTime(8000);
      });
      expect(screen.getByRole("status")).toHaveTextContent("Can’t reach this room.");
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(card("5")).toHaveAttribute("aria-pressed", "true");
      act(() => {
        socket().open();
      });
      answerWith(self);
      expect(sentOf("vote")).toHaveLength(1);
      act(() => {
        vi.advanceTimersByTime(8000);
      });
      expect(screen.queryByText(/Can’t reach this room/u)).not.toBeInTheDocument();
    });

    it("waits for the room like anyone else once it has been joined", () => {
      expect.hasAssertions();
      const { id, self, unmount } = renderNewRoom();
      act(() => {
        socket().open();
      });
      answerWith(self);
      unmount();
      render(<RoomPage id={id} />);
      expect(screen.getByRole("status")).toHaveTextContent("Connecting…");
    });

    it("doesn't change the phase it reads out when the room answers", () => {
      expect.hasAssertions();
      const { self } = renderNewRoom();
      const phase = screen.getByText("Voting in progress");
      expect(phase).toHaveAttribute("aria-live", "polite");
      act(() => {
        socket().open();
      });
      answerWith(self);
      expect(phase).toBeInTheDocument();
      expect(phase).toHaveTextContent("Voting in progress");
    });

    it("has no axe violations before the room answers", async () => {
      expect.hasAssertions();
      const { container } = renderNewRoom();
      await expectNoAxeViolations(container);
    });
  });

  describe("renaming", () => {
    async function renameInRoom(keys: string) {
      const user = userEvent.setup();
      await renderInRoom();
      await renameTo(user, keys);
      return user;
    }

    it("sends rename on Enter and saves the new name", async () => {
      await renameInRoom("Carol{Enter}");

      expect(sentOf("rename")).toStrictEqual([{ type: "rename", name: "Carol" }]);
      expect(localStorage.getItem("poker-name")).toBe("Carol");
      expect(screen.queryByRole("textbox", { name: "Your name" })).not.toBeInTheDocument();
    });

    it("returns focus to the name button after Enter or Escape", async () => {
      await renameInRoom("Carol{Enter}");
      expect(screen.getByRole("button", { name: /edit your name/i })).toHaveFocus();

      const user = userEvent.setup();
      await renameTo(user, "Dave{Escape}");
      expect(screen.getByRole("button", { name: /edit your name/i })).toHaveFocus();
    });

    it("sends rename on blur", async () => {
      const user = await renameInRoom("Carol");
      await user.click(document.body);

      expect(sentOf("rename")).toStrictEqual([{ type: "rename", name: "Carol" }]);
    });

    it("Escape cancels without sending anything", async () => {
      await renameInRoom("Carol{Escape}");

      expect(screen.queryByRole("textbox", { name: "Your name" })).not.toBeInTheDocument();
      expect(sentOf("rename")).toStrictEqual([]);
      expect(localStorage.getItem("poker-name")).toBe("Alice");
    });

    it("sends nothing for an empty name", async () => {
      await renameInRoom("   {Enter}");

      expect(sentOf("rename")).toStrictEqual([]);
      expect(localStorage.getItem("poker-name")).toBe("Alice");
    });

    it("sends nothing when the name is unchanged", async () => {
      await renameInRoom("Alice{Enter}");

      expect(sentOf("rename")).toStrictEqual([]);
    });
  });

  describe("header", () => {
    it("titles the page planning-poker and shows the room code", async () => {
      await renderInRoom();

      const h1 = screen.getByRole("heading", { level: 1, name: /^planning-poker/ });
      expect(h1.querySelector('.sm-mark .sm-cursor[aria-hidden="true"]')).not.toBeNull();
      expect(h1).not.toHaveTextContent("_");
      expect(screen.getByText("abc123")).toBeInTheDocument();
    });

    it("links the logo to the homepage without a full page load", async () => {
      const user = userEvent.setup();
      await renderInRoom();
      const link = screen.getByRole("link", { name: /leave room and go to the homepage/i });
      expect(link).toHaveAttribute("href", "/");

      await user.click(link);
      expect(goHome).toHaveBeenCalledWith("/");

      goHome.mockClear();
      await user.keyboard("{Control>}");
      await user.click(link);
      await user.keyboard("{/Control}");
      expect(goHome).not.toHaveBeenCalled();
    });

    it("shows voting and observing as two choices, with the current one pressed", async () => {
      await renderInRoom();

      const role = screen.getByRole("group", { name: "Your role" });
      expect(within(role).getByRole("button", { name: "Vote" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(within(role).getByRole("button", { name: "Observe" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    });
  });

  describe("round name", () => {
    it("shows the round name above the cards and the results, and sends a new one", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderInRoom(state({ topic: "Login page" }));
      const field = screen.getByRole("textbox", { name: "Round name" });
      expect(field).toHaveValue("Login page");

      await user.clear(field);
      await user.type(field, "Sign-up form{Enter}");
      expect(sentOf("setTopic")).toStrictEqual([{ type: "setTopic", topic: "Sign-up form" }]);

      act(() => {
        socket().receive(state({ phase: "revealed", topic: "Sign-up form" }));
      });
      expect(screen.getByRole("textbox", { name: "Round name" })).toHaveValue("Sign-up form");
    });
  });

  describe("observer toggle", () => {
    it("sends setObserver and saves the choice", async () => {
      const user = userEvent.setup();
      await renderInRoom();

      await user.click(screen.getByRole("button", { name: "Observe" }));

      expect(sentOf("setObserver")).toStrictEqual([{ type: "setObserver", isObserver: true }]);
      expect(localStorage.getItem("poker-observer")).toBe("true");
    });

    it("switching back to playing sends isObserver false", async () => {
      const user = userEvent.setup();
      await renderInRoom(observerState());

      await user.click(screen.getByRole("button", { name: "Vote" }));

      expect(sentOf("setObserver")).toStrictEqual([{ type: "setObserver", isObserver: false }]);
      expect(localStorage.getItem("poker-observer")).toBe("false");
    });
  });

  describe("when the browser blocks storage", () => {
    beforeEach(() => {
      vi.spyOn(globalThis, "localStorage", "get").mockImplementation(blocked);
      vi.spyOn(globalThis, "sessionStorage", "get").mockImplementation(blocked);
    });

    afterEach(() => vi.restoreAllMocks());

    it("still lets you join, change your name and role, and start voting", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      render(<RoomPage id="abc123" />);
      await user.type(screen.getByLabelText("Your name"), "Alice");
      await user.click(screen.getByRole("button", { name: "Enter room" }));
      act(() => {
        socket().open();
        socket().receive(state());
      });

      await user.click(screen.getByRole("button", { name: "Start voting on my own" }));
      expect(screen.getByRole("button", { name: "5" })).toBeInTheDocument();

      await renameTo(user, "Carol{Enter}");
      await user.click(screen.getByRole("button", { name: "Observe" }));
      expect(socket().sent).toStrictEqual([
        { type: "join", name: "Alice", isObserver: false },
        { type: "rename", name: "Carol" },
        { type: "setObserver", isObserver: true },
      ]);
    });
  });

  describe("inviting the team", () => {
    const ROOM_LINK = `${globalThis.location.origin}/room/abc123`;
    const bob: Participant = { id: "bob", name: "Bob", isObserver: false, vote: null };

    it("asks you to invite your team instead of showing the cards while you're alone", async () => {
      expect.hasAssertions();
      await renderAlone();
      expect(screen.getByRole("heading", { name: "Invite your team" })).toBeInTheDocument();
      expect(screen.getByText(ROOM_LINK.replace(/^https?:\/\//u, ""))).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "5" })).not.toBeInTheDocument();
    });

    it("shows the cards once someone else joins", async () => {
      expect.hasAssertions();
      await renderAlone();
      act(() => {
        socket().receive(state({ participants: { me: me(), bob } }));
      });
      expect(screen.queryByRole("heading", { name: "Invite your team" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "5" })).toBeInTheDocument();
    });

    it("keeps the cards after the last teammate leaves", async () => {
      expect.hasAssertions();
      await renderAlone();
      act(() => {
        socket().receive(state({ participants: { me: me(), bob } }));
      });
      act(() => {
        socket().receive(state());
      });
      expect(screen.getByRole("button", { name: "5" })).toBeInTheDocument();
    });

    it("lets you start voting on your own, and remembers that for the room", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderAlone();
      await user.click(screen.getByRole("button", { name: "Start voting on my own" }));
      expect(screen.getByRole("button", { name: "5" })).toBeInTheDocument();
      expect(sessionStorage.getItem("poker-invite-skipped:abc123")).toBe("true");
    });

    it("keeps the cards on reload after a teammate has joined and left", async () => {
      expect.hasAssertions();
      await renderAlone();
      act(() => {
        socket().receive(state({ participants: { me: me(), bob } }));
      });
      act(() => {
        socket().receive(state());
      });
      cleanup();
      await renderAlone();
      expect(screen.getByRole("button", { name: "5" })).toBeInTheDocument();
    });

    it("copies the room link without the rest of the address", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      const writeText = vi.fn<(text: string) => Promise<void>>(async () => {
        await Promise.resolve();
      });
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      await renderAlone();
      const invite = within(screen.getByRole("region", { name: "Invite your team" }));
      await user.click(invite.getByRole("button", { name: "Copy link" }));
      expect(writeText).toHaveBeenCalledWith(ROOM_LINK);
      expect(invite.getByRole("button", { name: "Copied" })).toBeInTheDocument();
      expect(invite.getByText("Room link copied to clipboard")).toHaveAttribute(
        "aria-live",
        "polite",
      );
    });

    it("opens the phone's share sheet when the browser has one", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      const share = vi.fn<(data: ShareData) => Promise<void>>(async () => {
        await Promise.resolve();
      });
      vi.stubGlobal(
        "navigator",
        Object.create(navigator, { share: { value: share }, onLine: { value: true } }),
      );
      await renderAlone();
      await user.click(screen.getByRole("button", { name: "Share link" }));
      expect(share).toHaveBeenCalledWith({ title: "Planning poker room", url: ROOM_LINK });
    });

    it("leaves out Share when the browser can't share", async () => {
      expect.hasAssertions();
      await renderAlone();
      expect(screen.queryByRole("button", { name: "Share link" })).not.toBeInTheDocument();
    });

    it("has no accessibility violations", async () => {
      expect.hasAssertions();
      await renderAlone();
      await expectNoAxeViolations(document.body);
    });
  });

  describe("reconnecting", () => {
    it("first retries a dropped connection after 300 ms, and never waits more than 2 seconds", async () => {
      expect.hasAssertions();
      await renderInRoom();
      expect(socket().options.minReconnectionDelay).toBe(300);
      expect(socket().options.maxReconnectionDelay).toBe(2000);
    });

    it("rejoins with the latest name and observer status, not the original ones", async () => {
      const user = userEvent.setup();
      await renderInRoom();

      await renameTo(user, "Carol{Enter}");
      act(() => socket().receive(state({ participants: { me: me({ name: "Carol" }) } })));

      await user.click(screen.getByRole("button", { name: "Observe" }));

      act(() => socket().open());

      const joins = sentOf("join");
      expect(joins).toHaveLength(2);
      expect(joins[1]).toStrictEqual({ type: "join", name: "Carol", isObserver: true });
    });

    describe("when the connection drops", () => {
      afterEach(() => vi.useRealTimers());

      it("names the round after rejoining when it was named during the drop", async () => {
        expect.hasAssertions();
        await dropConnection();
        const field = screen.getByRole("textbox", { name: "Round name" });
        fireEvent.change(field, { target: { value: "Login page" } });
        fireEvent.keyDown(field, { key: "Enter" });
        fireEvent.blur(field);
        act(() => {
          socket().open();
        });
        const types = socket().sent.map((m) => m.type);
        expect(types.lastIndexOf("setTopic")).toBeGreaterThan(types.lastIndexOf("join"));
        expect(sentOf("setTopic").at(-1)).toStrictEqual({ type: "setTopic", topic: "Login page" });
      });

      it("says nothing about a blip shorter than a second", async () => {
        expect.hasAssertions();
        await dropConnection();
        act(() => {
          vi.advanceTimersByTime(900);
        });
        expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
        expect(isPaused()).toBe(false);
      });

      it("says it's reconnecting and pauses the cards once a second has passed", async () => {
        expect.hasAssertions();
        await dropConnection();
        act(() => {
          vi.advanceTimersByTime(1000);
        });
        expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
        expect(isPaused()).toBe(true);
      });

      it("announces reconnecting from a live region that was already on the page", async () => {
        expect.hasAssertions();
        await dropConnection();
        const region = screen.getByRole("status");
        expect(region).toBeEmptyDOMElement();
        act(() => {
          vi.advanceTimersByTime(1000);
        });
        expect(region).toHaveTextContent("Reconnecting…");
      });

      it("goes back to normal as soon as the room answers again", async () => {
        expect.hasAssertions();
        await dropConnection();
        act(() => {
          vi.advanceTimersByTime(1000);
        });
        act(() => {
          socket().open();
          socket().receive(state());
        });
        expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
        expect(isPaused()).toBe(false);
      });

      it("treats the browser going offline as a dropped connection", async () => {
        expect.hasAssertions();
        vi.useFakeTimers();
        await renderInRoom();
        act(() => {
          globalThis.dispatchEvent(new Event("offline"));
          vi.advanceTimersByTime(1000);
        });
        expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
      });

      it("keeps the cards live when the browser blips offline but the socket stays open", async () => {
        expect.hasAssertions();
        vi.useFakeTimers();
        await renderInRoom();
        const live = socket();
        live.readyState = WebSocket.OPEN;
        act(() => {
          globalThis.dispatchEvent(new Event("offline"));
          vi.advanceTimersByTime(1500);
          globalThis.dispatchEvent(new Event("online"));
        });
        expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
        expect(isPaused()).toBe(false);
        expect(live.reconnects).toBe(0);
        expect(socket()).toBe(live);
      });

      it("keeps saying it's reconnecting after wifi returns until the room answers", async () => {
        expect.hasAssertions();
        vi.useFakeTimers();
        await renderInRoom();
        const live = socket();
        live.readyState = WebSocket.OPEN;
        act(() => {
          live.pong();
          globalThis.dispatchEvent(new Event("offline"));
          vi.advanceTimersByTime(1500);
          globalThis.dispatchEvent(new Event("online"));
        });
        expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
        act(() => {
          live.pong();
        });
        expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
        expect(socket()).toBe(live);
      });

      describe("when a tap goes unanswered", () => {
        it("tries a second connection, moves to it once it opens and lets the vote go", async () => {
          expect.hasAssertions();
          const { quiet, spare } = await tapInSilence();
          expect(quiet.closed).toBe(false);
          expect(card("5")).toHaveAttribute("aria-pressed", "true");
          act(() => {
            spare.open();
          });
          expect(expectReplaced(quiet).sent).toStrictEqual([
            { type: "join", name: "Alice", isObserver: false },
          ]);
          expect(card("5")).toHaveAttribute("aria-pressed", "false");
        });

        it("says it's reconnecting if nothing answers for another second", async () => {
          expect.hasAssertions();
          await tapInSilence();
          expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
          act(() => {
            vi.advanceTimersByTime(1000);
          });
          expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
        });

        it("stays on the first connection if its answer was only slow", async () => {
          expect.hasAssertions();
          const { quiet, spare } = await tapInSilence();
          act(() => {
            quiet.pong();
            vi.advanceTimersByTime(1500);
          });
          expect(spare.closed).toBe(true);
          expect(socket()).toBe(quiet);
          expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
        });

        it.each([
          ["wifi returns", () => globalThis.dispatchEvent(new Event("online"))],
          ["the tab is shown", () => document.dispatchEvent(new Event("visibilitychange"))],
        ])("starts the second connection afresh when %s", async (_, comeBack) => {
          expect.hasAssertions();
          const { quiet, spare } = await tapInSilence();
          quiet.readyState = WebSocket.OPEN;
          act(() => {
            comeBack();
          });
          expect(spare.closed).toBe(true);
          expect(quiet.closed).toBe(false);
          expect(sockets).toHaveLength(3);
          act(() => {
            sockets[2]!.open();
          });
          expect(socket()).toBe(sockets[2]);
        });

        it("moves to the second connection if the server closes the first", async () => {
          expect.hasAssertions();
          const { quiet, spare } = await tapInSilence();
          act(() => {
            quiet.serverClose(1000);
          });
          expect(expectReplaced(quiet)).toBe(spare);
        });

        it("closes both connections when you leave the room", async () => {
          expect.hasAssertions();
          const { quiet, spare } = await tapInSilence();
          cleanup();
          expect([quiet.closed, spare.closed]).toStrictEqual([true, true]);
        });
      });

      describe("when you come back to a tab after a while", () => {
        it("tries a second connection at once, and moves to it if it opens first", async () => {
          expect.assertions(12);
          const { first, spare } = await comeBackToOpenRoom();
          expect(first.closed).toBe(false);
          act(() => {
            spare.open();
          });
          expect(expectReplaced(first)).toBe(spare);
        });

        it("drops the second connection when the first one answers", async () => {
          expect.assertions(8);
          const { first, spare } = await comeBackToOpenRoom();
          act(() => {
            first.pong();
            vi.advanceTimersByTime(4000);
          });
          expect(spare.closed).toBe(true);
          expect(socket()).toBe(first);
          expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
        });

        it("connects again at once if the connection had already closed", async () => {
          expect.assertions(10);
          await dropConnection();
          const first = socket();
          first.readyState = WebSocket.CLOSED;
          leaveAndComeBack();
          expectReplaced(first);
        });

        it("stays out of a full room", async () => {
          expect.assertions(4);
          vi.useFakeTimers();
          await renderInRoom();
          act(() => {
            socket().serverClose(4000);
          });
          leaveAndComeBack();
          expect(sockets).toHaveLength(1);
        });
      });

      it("reconnects straight away when the browser comes back online", async () => {
        expect.hasAssertions();
        await renderInRoom();
        const first = socket();
        comeBackOnline();
        const replacement = expectReplaced(first);
        act(() => {
          replacement.open();
        });
        expect(replacement.sent).toStrictEqual([
          { type: "join", name: "Alice", isObserver: false },
        ]);
      });

      it("ignores a late close from the connection it replaced", async () => {
        expect.hasAssertions();
        await dropConnection();
        const first = socket();
        comeBackOnline();
        const replacement = expectReplaced(first);
        act(() => {
          replacement.open();
          replacement.receive(state());
          first.serverClose(1006);
          vi.advanceTimersByTime(1500);
        });
        expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
        expect(isPaused()).toBe(false);
      });

      it("joins once when a name is entered before the new connection opens", async () => {
        expect.hasAssertions();
        const user = userEvent.setup();
        render(<RoomPage id="abc123" />);
        const first = socket();
        act(() => {
          first.open();
        });
        comeBackOnline();
        const replacement = expectReplaced(first);
        await user.type(screen.getByRole("textbox"), "Alice{Enter}");
        expect(replacement.sent).toStrictEqual([]);
        act(() => {
          replacement.open();
        });
        expect(sentOf("join")).toHaveLength(1);
      });

      it("closes the new connection when you leave the room", async () => {
        expect.hasAssertions();
        await dropConnection();
        const first = socket();
        comeBackOnline();
        const replacement = expectReplaced(first);
        cleanup();
        expect(replacement.closed).toBe(true);
        comeBackOnline();
        expect(sockets).toHaveLength(2);
      });
    });
  });

  describe("unreachable room server", () => {
    afterEach(() => vi.useRealTimers());

    it("says the room can't be reached when no state arrives within 8 seconds", () => {
      expect.hasAssertions();
      vi.useFakeTimers();
      localStorage.setItem("poker-name", "Alice");
      render(<RoomPage id="abc123" />);

      act(() => {
        vi.advanceTimersByTime(7900);
      });
      expect(screen.getByRole("status")).toHaveTextContent("Connecting…");

      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.getByRole("status")).toHaveTextContent(
        "Can’t reach this room. Check your connection or VPN, then try again.",
      );
      expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    });

    it("opens a fresh connection on try again and joins once state arrives", () => {
      expect.hasAssertions();
      vi.useFakeTimers();
      localStorage.setItem("poker-name", "Alice");
      render(<RoomPage id="abc123" />);
      const first = socket();
      act(() => {
        vi.advanceTimersByTime(8000);
      });

      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      const replacement = expectReplaced(first);
      expect(screen.getByRole("status")).toHaveTextContent("Connecting…");

      act(() => {
        replacement.open();
        replacement.receive(state());
      });
      expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
      expect(screen.getByText("abc123")).toBeInTheDocument();
    });

    it("never shows the unreachable message once the room has loaded", async () => {
      expect.hasAssertions();
      vi.useFakeTimers();
      await renderInRoom();
      act(() => {
        vi.advanceTimersByTime(20_000);
      });
      expect(screen.queryByText(/Can’t reach this room/u)).not.toBeInTheDocument();
    });
  });

  describe("full room", () => {
    it("stops reconnecting and says the room is full", async () => {
      localStorage.setItem("poker-name", "Alice");
      render(<RoomPage id="abc123" />);
      const s = socket();
      await act(async () => s.serverClose(4000));

      expect(s.closed).toBe(true);
      expect(screen.getByRole("status")).toHaveTextContent(
        "This room is full. Try again later, or start a new room.",
      );
    });

    it("stays out when the browser comes back online", () => {
      expect.hasAssertions();
      localStorage.setItem("poker-name", "Alice");
      render(<RoomPage id="abc123" />);
      const refused = socket();
      act(() => {
        refused.serverClose(4000);
      });
      comeBackOnline();
      expect(sockets).toStrictEqual([refused]);
      expect(refused.closed).toBe(true);
      expect(refused.reconnects).toBe(0);
      expect(screen.getByRole("status")).toHaveTextContent("This room is full.");
    });

    it("offers a way out of a full room", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      localStorage.setItem("poker-name", "Alice");
      render(<RoomPage id="abc123" />);
      act(() => {
        socket().serverClose(4000);
      });

      await user.click(screen.getByRole("button", { name: "Start a new room" }));
      expect(goHome).toHaveBeenCalledWith("/");
    });

    it("keeps reconnecting after an ordinary disconnect", async () => {
      await renderInRoom();
      const s = socket();
      await act(async () => s.serverClose(1006));
      expect(s.closed).toBe(false);
    });
  });

  describe("taking a vote back and the countdown", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("takes your vote back when you tap your chosen card again", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderInRoom(
        state({ participants: { me: me({ vote: "5" }), bob: me({ id: "bob", name: "Bob" }) } }),
      );
      await user.click(screen.getByRole("button", { name: "5" }));
      expect(sentOf("unvote")).toStrictEqual([{ type: "unvote", round: 0 }]);
      expect(sentOf("vote")).toStrictEqual([]);
    });

    it("says everyone has voted during the countdown and keeps the cards open", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ phase: "countdown", participants: { me: me({ vote: "5" }) } }));
      expect(screen.getByText(/Everyone’s voted, flipping now/u)).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "8" }));
      expect(sentOf("vote")).toStrictEqual([{ type: "vote", value: "8", round: 0 }]);
    });

    it("explains the vote marks", async () => {
      expect.hasAssertions();
      await renderInRoom();
      expect(screen.getByText("Thinking")).toBeInTheDocument();
      expect(screen.getByText("Voted")).toBeInTheDocument();
    });

    it("votes with a number key", async () => {
      expect.hasAssertions();
      await renderInRoom(
        state({ participants: { me: me(), bob: me({ id: "bob", name: "Bob" }) } }),
      );
      fireEvent.keyDown(document.body, { key: "8" });
      expect(sentOf("vote")).toStrictEqual([{ type: "vote", value: "8", round: 0 }]);
    });

    it("votes 13 when 1 and 3 are typed together, and 1 when 1 is typed alone", async () => {
      expect.hasAssertions();
      await renderInRoom(
        state({ participants: { me: me(), bob: me({ id: "bob", name: "Bob" }) } }),
      );
      vi.useFakeTimers();
      fireEvent.keyDown(document.body, { key: "1" });
      fireEvent.keyDown(document.body, { key: "3" });
      expect(sentOf("vote")).toStrictEqual([{ type: "vote", value: "13", round: 0 }]);
      fireEvent.keyDown(document.body, { key: "1" });
      expect(sentOf("vote")).toHaveLength(1);
      act(() => {
        vi.advanceTimersByTime(700);
      });
      expect(sentOf("vote")).toStrictEqual([
        { type: "vote", value: "13", round: 0 },
        { type: "vote", value: "1", round: 0 },
      ]);
    });

    it("doesn't vote while you type your name", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderInRoom(
        state({ participants: { me: me(), bob: me({ id: "bob", name: "Bob" }) } }),
      );
      await renameTo(user, "Ann8");
      expect(sentOf("vote")).toStrictEqual([]);
    });
  });

  describe("a card typed as 1 or 2, which could still become 13 or 21", () => {
    const bob = me({ id: "bob", name: "Bob" });
    const bobVoted = { ...bob, vote: "hidden" };
    const GAP_MS = 600;

    beforeEach(() => {
      vi.useFakeTimers();
      capture.mockClear();
      vi.stubGlobal("posthog", { capture });
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    function wait(ms = GAP_MS) {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    }

    it("is picked at once, but only counts and is only sent once it can't grow", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      const count = screen.getByText(/of 2 voted/u);
      card("5").focus();
      press("1");
      expectPicked("1");
      wait(GAP_MS - 1);
      expectPicked("1");
      expect(count).toHaveTextContent("0 of 2 voted");
      expect(screen.queryByText("voted", { selector: "li .sr-only" })).not.toBeInTheDocument();
      expect(screen.queryByText(/You voted/u)).not.toBeInTheDocument();
      expect(votesSent()).toStrictEqual([]);

      wait(1);
      expectPicked("1");
      expect(screen.getByText(/You voted 1/u)).toBeInTheDocument();
      expect(count).toHaveTextContent("1 of 2 voted");
      expect(votesSent()).toStrictEqual(["1"]);
      expect(eventsSent("vote_cast")).toHaveLength(1);
      expect(card("5")).toHaveFocus();
    });

    it.each([
      ["1", "3", "13"],
      ["2", "1", "21"],
    ])("turns %s then %s into one vote for %s, without a countdown on the way", async (a, b, c) => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob: bobVoted } }));
      press(a);
      expectPicked(a);
      expect(screen.queryByText(/Everyone’s voted/u)).not.toBeInTheDocument();
      press(b);
      expectPicked(c);
      expect(screen.getByText(/Everyone’s voted/u)).toBeInTheDocument();
      wait();
      expect(votesSent()).toStrictEqual([c]);
      expect(eventsSent("vote_cast")).toHaveLength(1);
      expect(eventsSent("votes_revealed")).toHaveLength(1);
    });

    it("doesn't flip an empty round if the connection drops while asking", async () => {
      expect.assertions(7);
      await renderInRoom(state({ participants: { me: me(), bob } }));
      press("1");
      press("f");
      act(() => {
        socket().serverClose(1006);
      });
      act(() => {
        screen.getByRole("button", { name: "Flip anyway" }).click();
      });
      expect(screen.queryByText(/Flip now/u)).not.toBeInTheDocument();
      expect(sentOf("reveal")).toStrictEqual([]);
      expect(eventsSent("votes_revealed")).toHaveLength(0);
    });

    it("goes to the last key when two different cards are typed quickly", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      press("1");
      press("2");
      expectPicked("2");
      wait(GAP_MS - 1);
      press("5");
      expectPicked("5");
      wait();
      expect(votesSent()).toStrictEqual(["5"]);
    });

    it("isn't lost to a key that isn't a card, which also stops it growing", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      press("1");
      press("z");
      expectPicked("1");
      wait();
      expect(votesSent()).toStrictEqual(["1"]);
      press("1");
      press("z");
      press("3");
      expect(votesSent()).toStrictEqual(["1", "3"]);
    });

    it("votes once however long the key is held", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      press("8");
      press("8", { repeat: true });
      press("8", { repeat: true });
      expect(votesSent()).toStrictEqual(["8"]);
      press("1");
      wait(400);
      press("1", { repeat: true });
      wait(200);
      press("1", { repeat: true });
      wait();
      expect(votesSent()).toStrictEqual(["8", "1"]);
    });

    it("gives way to a click on another card", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      press("1");
      tap("5");
      expectPicked("5");
      wait();
      expectPicked("5");
      expect(votesSent()).toStrictEqual(["5"]);
    });

    it("sends nothing when you tap it again and had no vote", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      press("1");
      tap("1");
      expectPicked();
      wait();
      expectPicked();
      expect(votesSent()).toStrictEqual([]);
    });

    it("takes back your earlier vote too when you tap it again", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me({ vote: "5" }), bob } }));
      press("1");
      expectPicked("1");
      tap("1");
      expectPicked();
      wait();
      expect(votesSent()).toStrictEqual(["taken back"]);
    });

    it("keeps your card when you type it again, and still lets you take it back", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me({ vote: "1" }), bob } }));
      press("1");
      expectPicked("1");
      wait();
      expectPicked("1");
      press("1");
      tap("1");
      expectPicked();
      wait();
      expectPicked();
      expect(votesSent()).toStrictEqual(["1", "taken back"]);
    });

    it("goes back to your earlier vote on Escape", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me({ vote: "5" }), bob } }));
      press("1");
      expectPicked("1");
      press("Escape");
      expectPicked("5");
      press("3");
      expect(votesSent()).toStrictEqual(["3"]);
    });

    it("is kept when Escape answers the flip question instead", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me({ vote: "5" }), bob } }));
      press("f");
      press("1");
      press("Escape");
      expect(screen.queryByRole("group", { name: "Confirm flip" })).not.toBeInTheDocument();
      expectPicked("1");
      wait();
      expect(votesSent()).toStrictEqual(["1"]);
    });

    it.each<[string, Partial<RoomState>]>([
      ["round", { round: 1 }],
      ["deck", { round: 1, deck: "tshirt" }],
    ])("is dropped when the %s changes", async (_what, change) => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      press("1");
      expectPicked("1");
      act(() => {
        socket().receive(state({ participants: { me: me(), bob }, ...change }));
      });
      expectPicked();
      wait();
      expectPicked();
      expect(votesSent()).toStrictEqual([]);
    });

    it("doesn't grow into 13 across a new round", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      press("1");
      act(() => {
        socket().receive(state({ participants: { me: me(), bob }, round: 1 }));
      });
      press("3");
      expectPicked("3");
      expect(sentOf("vote")).toStrictEqual([{ type: "vote", value: "3", round: 1 }]);
    });

    it("is dropped when someone flips the cards", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob: bobVoted } }));
      press("1");
      expectPicked("1");
      act(() => {
        socket().receive(
          state({ phase: "revealed", participants: { me: me(), bob: { ...bob, vote: "3" } } }),
        );
      });
      wait();
      expect(votesSent()).toStrictEqual([]);
    });

    it("is dropped when you start observing, and doesn't come back", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      press("1");
      expectPicked("1");
      act(() => {
        socket().receive(state({ participants: { me: me({ isObserver: true }), bob } }));
      });
      act(() => {
        socket().receive(state({ participants: { me: me(), bob } }));
      });
      expectPicked();
      wait();
      expect(votesSent()).toStrictEqual([]);
    });

    it("is dropped when you leave the room", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      const left = socket();
      press("1");
      expectPicked("1");
      cleanup();
      wait();
      expect(left.sent.map(({ type }) => type)).toStrictEqual(["join"]);
      expect(eventsSent("vote_cast")).toStrictEqual([]);
    });

    it.each(["T-shirt", "Undo new round"])("is dropped when you press %s", async (button) => {
      expect.assertions(7);
      await renderInRoom(state({ participants: { me: me(), bob }, lastRound: { bob: "3" } }));
      press("1");
      expectPicked("1");
      fireEvent.click(screen.getByRole("button", { name: button }));
      expect(screen.queryByRole("button", { pressed: true, name: "1" })).not.toBeInTheDocument();
      wait();
      expect(votesSent()).toStrictEqual([]);
      expect(eventsSent("vote_cast")).toStrictEqual([]);
    });

    it("is still sent once if you switch to another tab", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      press("1");
      const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      fireEvent.blur(globalThis.window);
      fireEvent(document, new Event("visibilitychange"));
      expectPicked("1");
      wait();
      hidden.mockRestore();
      expect(votesSent()).toStrictEqual(["1"]);
    });

    it("is sent before the flip when you press F as the last voter", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob: bobVoted } }));
      press("1");
      press("f");
      wait();
      expect(socket().sent.slice(1)).toStrictEqual([
        { type: "vote", value: "1", round: 0 },
        { type: "reveal", round: 0 },
      ]);
      expect(capture.mock.calls.slice(-2)).toStrictEqual([
        ["vote_cast", { deck: "fibonacci" }],
        ["votes_revealed", { voters: 2, auto: true }],
      ]);
    });

    it("is sent when F asks about the others, even as the first vote", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      press("1");
      press("f");
      expect(votesSent()).toStrictEqual(["1"]);
      expect(screen.getByRole("group", { name: "Confirm flip" })).toHaveTextContent(
        "Flip now? Bob hasn’t voted yet.",
      );
      press("2");
      fireEvent.click(screen.getByRole("button", { name: "Flip anyway" }));
      wait();
      expect(socket().sent.slice(1)).toStrictEqual([
        { type: "vote", value: "1", round: 0 },
        { type: "vote", value: "2", round: 0 },
        { type: "reveal", round: 0 },
      ]);
    });

    it("stops showing once the page says it's reconnecting", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me(), bob } }));
      act(() => {
        socket().serverClose(1006);
      });
      wait(900);
      press("1");
      expectPicked("1");
      wait(100);
      expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
      expectPicked();
    });

    it("counts in the room's own round when a new room answers while it waits", () => {
      expect.hasAssertions();
      const { self } = renderNewRoom();
      act(() => {
        socket().open();
      });
      press("1");
      expectPicked("1");
      answerWith(self);
      expectPicked("1");
      expect(votesSent()).toStrictEqual([]);
      wait();
      expectPicked("1");
      expect(sentOf("vote")).toStrictEqual([{ type: "vote", value: "1", round: 700 }]);
    });

    it("is dropped when a teammate got into the new room first", () => {
      expect.hasAssertions();
      const { self } = renderNewRoom();
      act(() => {
        socket().open();
      });
      press("1");
      expectPicked("1");
      answerWith(self, {}, { participants: { bob } });
      expectPicked();
      wait();
      expect(votesSent()).toStrictEqual([]);
    });
  });

  describe("your vote before the server answers", () => {
    const bob = me({ id: "bob", name: "Bob" });
    const waitingRoom = state({ participants: { me: me(), bob } });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("shows the card, the count and your row as voted straight away", async () => {
      expect.hasAssertions();
      await renderInRoom(waitingRoom);
      tap("5");
      expect(card("5")).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByText(/of 2 voted/u)).toHaveTextContent("1 of 2 voted");
      expect(screen.getAllByText("voted", { selector: "li .sr-only" })).not.toHaveLength(0);
      expect(screen.getByText(/You voted 5/u)).toBeInTheDocument();

      tap("5");
      expect(card("5")).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByText(/of 2 voted/u)).toHaveTextContent("0 of 2 voted");
      expect(sentOf("vote")).toHaveLength(1);
      expect(sentOf("unvote")).toHaveLength(1);
    });

    it("keeps the last card you tapped while the answer to an earlier one comes in", async () => {
      expect.hasAssertions();
      await renderInRoom(waitingRoom);
      tap("3");
      tap("5");
      act(() => {
        socket().receive(state({ participants: { me: me({ vote: "3" }), bob } }));
      });
      expect(card("3")).toHaveAttribute("aria-pressed", "false");
      expect(card("5")).toHaveAttribute("aria-pressed", "true");
    });

    it("says once that everyone has voted when yours is the last vote", async () => {
      expect.hasAssertions();
      const voted = { ...bob, vote: "hidden" };
      await renderInRoom(state({ participants: { me: me(), bob: voted } }));
      tap("3");
      const announcement = screen.getByText(/Everyone’s voted/u);
      act(() => {
        socket().receive(
          state({ phase: "countdown", participants: { me: me({ vote: "3" }), bob: voted } }),
        );
      });
      expect(screen.getByText(/Everyone’s voted/u)).toBe(announcement);
      expect(card("3")).toBeInTheDocument();
    });

    it("lets go of a vote the server never answers", async () => {
      expect.hasAssertions();
      vi.useFakeTimers();
      await renderInRoom(waitingRoom);
      tap("5");
      act(() => {
        vi.advanceTimersByTime(4900);
      });
      expect(card("5")).toHaveAttribute("aria-pressed", "true");
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(card("5")).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByText(/of 2 voted/u)).toHaveTextContent("0 of 2 voted");
    });

    it("counts the five seconds from the oldest unanswered tap", async () => {
      expect.hasAssertions();
      vi.useFakeTimers();
      await renderInRoom(waitingRoom);
      tap("5");
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      tap("8");
      act(() => {
        vi.advanceTimersByTime(2100);
      });
      expect(card("8")).toHaveAttribute("aria-pressed", "false");
    });

    it("doesn't show a tap made while the browser is offline", async () => {
      expect.hasAssertions();
      await renderInRoom(waitingRoom);
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      tap("5");
      expect(card("5")).toHaveAttribute("aria-pressed", "false");
    });

    it("lets go of an unanswered vote when the connection drops, and shows none while it's down", async () => {
      expect.hasAssertions();
      await renderInRoom(waitingRoom);
      tap("5");
      act(() => {
        socket().serverClose(1006);
      });
      expect(card("5")).toHaveAttribute("aria-pressed", "false");
      tap("8");
      expect(card("8")).toHaveAttribute("aria-pressed", "false");
    });
  });

  describe("your other taps before the server answers", () => {
    const bob = me({ id: "bob", name: "Bob" });
    const waitingRoom = state({ participants: { me: me(), bob } });
    const flippedRoom = state({
      phase: "revealed",
      participants: { me: me({ vote: "5" }), bob: { ...bob, vote: "3" } },
    });
    const nextRound = state({
      round: 1,
      participants: { me: me(), bob },
      lastRound: { me: "5", bob: "3" },
    });

    beforeEach(() => {
      capture.mockClear();
      vi.stubGlobal("posthog", { capture });
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it("shows a new round and its undo at once, and reads each out when the server answers", async () => {
      expect.assertions(12);
      await renderInRoom(flippedRoom);
      clickButton("New round");
      expectPicked();
      expect(screen.getByText(/of 2 voted/u)).toHaveTextContent("0 of 2 voted");
      expect(announced()).toBe("Cards revealed");
      serverSays(nextRound);
      expect(announced()).toBe("Voting in progress");

      clickButton("Undo new round");
      expect(screen.getByRole("img", { name: "Bob: 3" })).toBeInTheDocument();
      expect(announced()).toBe("Voting in progress");
      serverSays({ ...flippedRoom, round: 1 });
      expect(screen.getByRole("img", { name: "Bob: 3" })).toBeInTheDocument();
      expect(announced()).toBe("Cards revealed");
    });

    it("doesn't undo the new round with the second half of a double click", async () => {
      expect.assertions(7);
      await renderInRoom(flippedRoom);
      fireEvent.click(screen.getByRole("button", { name: "New round" }), { detail: 1 });
      const undo = screen.getByRole("button", { name: "Undo new round" });
      fireEvent.click(undo, { detail: 2 });
      expectPicked();
      expect(sentOf("restoreRound")).toStrictEqual([]);
      fireEvent.click(undo, { detail: 1 });
      expect(sentOf("restoreRound")).toHaveLength(1);
    });

    it("doesn't start another round with the second half of a double click on undo", async () => {
      expect.assertions(7);
      await renderInRoom(nextRound);
      fireEvent.click(screen.getByRole("button", { name: "Undo new round" }), { detail: 1 });
      const newRound = screen.getByRole("button", { name: "New round" });
      fireEvent.click(newRound, { detail: 2 });
      expect(newRound).toBeInTheDocument();
      expect(sentOf("newRound")).toStrictEqual([]);
      fireEvent.click(newRound, { detail: 1 });
      expect(sentOf("newRound")).toHaveLength(1);
    });

    it("shows a new deck at once, with nothing left to undo", async () => {
      expect.assertions(6);
      await renderInRoom(nextRound);
      clickButton("T-shirt");
      expect(card("XXL")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Undo new round" })).not.toBeInTheDocument();
      expect(sentOf("changeDeck")).toStrictEqual([
        { type: "changeDeck", deck: "tshirt", round: 1 },
      ]);
    });

    it("sends a card tapped in the new round once, with that round's number", async () => {
      expect.assertions(8);
      await renderInRoom(flippedRoom);
      clickButton("New round");
      tap("8");
      expectPicked("8");
      serverSays(nextRound);
      expectPicked("8");
      expect(sentOf("vote")).toStrictEqual([{ type: "vote", value: "8", round: 1 }]);
      expect(capture.mock.calls.filter(([event]) => event !== "room_joined")).toStrictEqual([
        ["vote_cast", { deck: "fibonacci" }],
      ]);
    });

    it("shows a new role at once, and lets the server say that everyone has voted", async () => {
      expect.assertions(8);
      const voted = { ...bob, vote: "hidden" };
      await renderInRoom(state({ participants: { me: me(), bob: voted } }));
      clickButton("Observe");
      expect(screen.queryByRole("group", { name: "Cards" })).not.toBeInTheDocument();
      expect(screen.getByText(/of 1 voted/u)).toHaveTextContent("1 of 1 voted");
      expect(screen.queryByText(/Everyone’s voted/u)).not.toBeInTheDocument();
      serverSays(
        state({ phase: "countdown", participants: { me: me({ isObserver: true }), bob: voted } }),
      );
      expect(screen.getByText(/Everyone’s voted/u)).toBeInTheDocument();
      expect(eventsSent("votes_revealed")).toStrictEqual([
        ["votes_revealed", { voters: 1, auto: true }],
      ]);
    });

    it("never shows the old round name or your old name after you press Enter", async () => {
      expect.assertions(5);
      const user = userEvent.setup();
      await renderInRoom(waitingRoom);
      const roundName = screen.getByRole("textbox", { name: "Round name" });
      await user.type(roundName, "Login page{Enter}");
      expect(roundName).toHaveValue("Login page");
      await renameTo(user, "Zoe{Enter}");
      const nameButton = screen.getByRole("button", { name: /edit your name/iu });
      expect(nameButton).toHaveTextContent("Zoe");
      expect(nameButton).toHaveFocus();
    });

    it("leaves focus where you put it when the server answers", async () => {
      expect.assertions(7);
      await renderInRoom(flippedRoom);
      focus("New round");
      clickButton("New round");
      expect(document.body).toHaveFocus();
      focus("8");
      serverSays(nextRound);
      expect(card("8")).toHaveFocus();
      focus("T-shirt");
      clickButton("T-shirt");
      serverSays(state({ round: 2, deck: "tshirt", participants: { me: me(), bob } }));
      expect(screen.getByRole("button", { name: "T-shirt" })).toHaveFocus();
    });

    it.each<[string, () => void]>([
      [
        "goes unanswered for five seconds",
        () => {
          vi.advanceTimersByTime(5100);
        },
      ],
      [
        "is on its way when the connection drops",
        () => {
          sockets[0]!.serverClose(1006);
        },
      ],
    ])("goes back to the results when a new round %s", async (_what, trouble) => {
      expect.assertions(5);
      vi.useFakeTimers();
      await renderInRoom(flippedRoom);
      clickButton("New round");
      expect(screen.queryByRole("img", { name: "Bob: 3" })).not.toBeInTheDocument();
      act(trouble);
      expect(screen.getByRole("img", { name: "Bob: 3" })).toBeInTheDocument();
      expect(announced()).toBe("Cards revealed");
    });

    it("shows nothing early while the browser is offline or the connection is down", async () => {
      expect.assertions(6);
      await renderInRoom(flippedRoom);
      const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      clickButton("New round");
      expect(screen.getByRole("img", { name: "Bob: 3" })).toBeInTheDocument();
      online.mockReturnValue(true);
      act(() => {
        socket().serverClose(1006);
      });
      clickButton("New round");
      clickButton("Observe");
      expect(screen.getByRole("img", { name: "Bob: 3" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Vote" })).toHaveAttribute("aria-pressed", "true");
    });
  });

  describe("phases", () => {
    it("voting phase shows the deck, vote count and flip cards, which sends reveal", async () => {
      const user = userEvent.setup();
      await renderInRoom(
        state({
          participants: {
            me: me({ vote: "5" }),
            bob: me({ id: "bob", name: "Bob" }),
          },
        }),
      );

      expect(screen.getByRole("group", { name: "Card deck" })).toBeInTheDocument();
      expect(screen.getByText(/of 2 voted/)).toHaveTextContent("1 of 2 voted");
      expect(screen.queryByRole("button", { name: "New round" })).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Flip cards" }));
      await user.click(screen.getByRole("button", { name: "Flip anyway" }));
      expect(sentOf("reveal")).toStrictEqual([{ type: "reveal", round: 0 }]);
    });

    it("flips straight away once everyone has voted", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderInRoom(
        state({
          phase: "countdown",
          participants: { me: me({ vote: "5" }), bob: me({ id: "bob", name: "Bob", vote: "3" }) },
        }),
      );
      await user.click(screen.getByRole("button", { name: "Flip cards" }));
      expect(sentOf("reveal")).toStrictEqual([{ type: "reveal", round: 0 }]);
    });

    it("asks before flipping while someone is still thinking, naming who", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderInRoom(
        state({
          participants: {
            me: me({ vote: "5" }),
            bob: me({ id: "bob", name: "Bob" }),
            cat: me({ id: "cat", name: "Cat" }),
            obs: me({ id: "obs", name: "Olly", isObserver: true }),
          },
        }),
      );

      await user.click(screen.getByRole("button", { name: "Flip cards" }));
      expect(sentOf("reveal")).toStrictEqual([]);
      const guard = screen.getByRole("group", { name: "Confirm flip" });
      expect(guard).toHaveTextContent("Flip now? Bob and Cat haven’t voted yet.");
      await expectNoAxeViolations(document.body);

      await user.click(within(guard).getByRole("button", { name: "Keep waiting" }));
      expect(screen.queryByRole("group", { name: "Confirm flip" })).not.toBeInTheDocument();
      expect(sentOf("reveal")).toStrictEqual([]);
    });

    it("can't flip before anyone has voted", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderInRoom(
        state({ participants: { me: me(), bob: me({ id: "bob", name: "Bob" }) } }),
      );
      expect(screen.getByRole("button", { name: "Flip cards" })).toBeDisabled();
      await user.keyboard("f");
      expect(screen.queryByRole("group", { name: "Confirm flip" })).not.toBeInTheDocument();
      expect(sentOf("reveal")).toStrictEqual([]);
    });

    it("moves focus to the question, reads it out, and answers it with F or Escape", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      const waiting = { me: me({ vote: "5" }), bob: me({ id: "bob", name: "Bob" }) };
      await renderInRoom(state({ participants: waiting }));

      await user.keyboard("f");
      const keepWaiting = screen.getByRole("button", { name: "Keep waiting" });
      expect(keepWaiting).toHaveFocus();
      expect(keepWaiting).toHaveAccessibleDescription("Flip now? Bob hasn’t voted yet.");
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("group", { name: "Confirm flip" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Flip cards" })).toHaveFocus();
      expect(sentOf("reveal")).toStrictEqual([]);

      await user.keyboard("f");
      await user.keyboard("f");
      expect(sentOf("reveal")).toStrictEqual([{ type: "reveal", round: 0 }]);
    });

    it("says you when you haven't voted yet", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderInRoom(
        state({ participants: { me: me(), bob: me({ id: "bob", name: "Bob", vote: "3" }) } }),
      );
      await user.click(screen.getByRole("button", { name: "Flip cards" }));
      expect(screen.getByRole("group", { name: "Confirm flip" })).toHaveTextContent(
        "Flip now? You haven’t voted yet.",
      );

      await user.click(screen.getByRole("button", { name: "Keep waiting" }));
      act(() => {
        socket().receive(
          state({
            participants: {
              me: me(),
              bob: me({ id: "bob", name: "Bob", vote: "3" }),
              cat: me({ id: "cat", name: "Cat" }),
            },
          }),
        );
      });
      await user.click(screen.getByRole("button", { name: "Flip cards" }));
      expect(screen.getByRole("group", { name: "Confirm flip" })).toHaveTextContent(
        "Flip now? Cat and you haven’t voted yet.",
      );
    });

    it("counts the people still thinking when there are more than three", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      const others = Object.fromEntries(
        ["b", "c", "d", "e"].map((id) => [id, me({ id, name: id.toUpperCase() })]),
      );
      await renderInRoom(state({ participants: { me: me({ vote: "5" }), ...others } }));
      await user.click(screen.getByRole("button", { name: "Flip cards" }));
      expect(screen.getByRole("group", { name: "Confirm flip" })).toHaveTextContent(
        "Flip now? 4 people haven’t voted yet.",
      );
    });

    it("drops the question once the last vote comes in", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderInRoom(
        state({ participants: { me: me({ vote: "5" }), bob: me({ id: "bob", name: "Bob" }) } }),
      );
      await user.click(screen.getByRole("button", { name: "Flip cards" }));
      act(() => {
        socket().receive(
          state({
            phase: "countdown",
            participants: {
              me: me({ vote: "5" }),
              bob: me({ id: "bob", name: "Bob", vote: "3" }),
            },
          }),
        );
      });
      expect(screen.queryByRole("group", { name: "Confirm flip" })).not.toBeInTheDocument();
    });

    it("forgets the question once the cards are flipped by someone else", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      const waiting = { me: me({ vote: "5" }), bob: me({ id: "bob", name: "Bob" }) };
      await renderInRoom(state({ participants: waiting }));
      await user.click(screen.getByRole("button", { name: "Flip cards" }));
      act(() => {
        socket().receive(state({ phase: "revealed", participants: waiting }));
      });
      act(() => {
        socket().receive(
          state({ participants: { me: me(), bob: me({ id: "bob", name: "Bob" }) } }),
        );
      });
      expect(screen.queryByRole("group", { name: "Confirm flip" })).not.toBeInTheDocument();
    });

    it("offers the last round back after a new round, until someone votes", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderInRoom(state({ lastRound: { me: "5" } }));
      await user.click(screen.getByRole("button", { name: "Undo new round" }));
      expect(sentOf("restoreRound")).toStrictEqual([{ type: "restoreRound", round: 0 }]);

      act(() => {
        socket().receive(state({ participants: { me: me({ vote: "3" }) }, lastRound: null }));
      });
      expect(screen.queryByRole("button", { name: "Undo new round" })).not.toBeInTheDocument();
    });

    it("flips on the f key, asking first while someone is thinking, and starts a new round on n", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      const waiting = { me: me({ vote: "5" }), bob: me({ id: "bob", name: "Bob" }) };
      await renderInRoom(state({ participants: waiting }));
      expect(screen.getByRole("button", { name: "Flip cards" })).toHaveAttribute(
        "aria-keyshortcuts",
        "F",
      );

      await user.keyboard("f");
      expect(screen.getByRole("group", { name: "Confirm flip" })).toBeInTheDocument();
      expect(sentOf("reveal")).toStrictEqual([]);

      act(() => {
        socket().receive(state({ phase: "revealed", participants: waiting }));
      });
      expect(screen.getByRole("button", { name: "New round" })).toHaveAttribute(
        "aria-keyshortcuts",
        "N",
      );
      await user.keyboard("n");
      expect(sentOf("newRound")).toStrictEqual([{ type: "newRound", round: 0 }]);
    });

    it("ignores F and N while you type your name or hold a modifier", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderInRoom(
        state({
          participants: { me: me({ vote: "5" }), bob: me({ id: "bob", name: "Bob", vote: "3" }) },
        }),
      );
      await user.keyboard("{Control>}f{/Control}");
      await renameTo(user, "fn");
      expect(sentOf("reveal")).toStrictEqual([]);

      act(() => {
        socket().receive(state({ phase: "revealed", participants: { me: me({ vote: "5" }) } }));
      });
      fireEvent.keyDown(document.body, { key: "n", ctrlKey: true });
      await user.type(screen.getByRole("textbox", { name: "Your name" }), "n");
      expect(sentOf("newRound")).toStrictEqual([]);
    });

    it("explains how it works below the table in both phases", async () => {
      expect.hasAssertions();
      await renderInRoom();
      expect(screen.getByText("How it works")).toBeInTheDocument();
      act(() => {
        socket().receive(state({ phase: "revealed" }));
      });
      expect(screen.getByText("How it works")).toBeInTheDocument();
    });

    it("keeps flip cards quiet until someone votes, then makes it the main button", async () => {
      expect.hasAssertions();
      await renderInRoom(state({ participants: { me: me() } }));
      expect(screen.getByRole("button", { name: "Flip cards" })).not.toHaveClass("bg-ink");

      act(() => {
        socket().receive(state({ participants: { me: me({ vote: "5" }) } }));
      });
      expect(screen.getByRole("button", { name: "Flip cards" })).toHaveClass("bg-ink");
    });

    it("changes the deck straight away when nobody has voted", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderInRoom();
      await user.click(screen.getByRole("button", { name: "T-shirt" }));
      expect(sentOf("changeDeck")).toStrictEqual([
        { type: "changeDeck", deck: "tshirt", round: 0 },
      ]);
    });

    it("asks before a deck change clears votes, and sends nothing if you keep the deck", async () => {
      expect.hasAssertions();
      const user = userEvent.setup();
      await renderInRoom(
        state({
          participants: { me: me({ vote: "5" }), bob: me({ id: "bob", name: "Bob", vote: "3" }) },
        }),
      );

      await user.click(screen.getByRole("button", { name: "T-shirt" }));
      expect(sentOf("changeDeck")).toStrictEqual([]);
      expect(screen.getByText(/Switch to T-shirt\?/u)).toHaveTextContent(
        "Switch to T-shirt? This clears 2 votes.",
      );

      await user.click(screen.getByRole("button", { name: "Keep Fibonacci" }));
      expect(screen.queryByText(/Switch to/u)).not.toBeInTheDocument();
      expect(sentOf("changeDeck")).toStrictEqual([]);

      await user.click(screen.getByRole("button", { name: "T-shirt" }));
      await user.click(screen.getByRole("button", { name: "Switch deck" }));
      expect(sentOf("changeDeck")).toStrictEqual([
        { type: "changeDeck", deck: "tshirt", round: 0 },
      ]);
    });

    it("voting phase hides the deck for an observer", async () => {
      await renderInRoom(observerState());

      expect(screen.queryByRole("group", { name: "Card deck" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Flip cards" })).toBeInTheDocument();
      expect(screen.getByText("Observing", { selector: "section p" })).toBeInTheDocument();
    });

    it("revealed phase shows results and new round instead of the deck", async () => {
      const user = userEvent.setup();
      await renderInRoom(state({ phase: "revealed", participants: { me: me({ vote: "5" }) } }));

      expect(screen.queryByRole("group", { name: "Card deck" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Flip cards" })).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "New round" }));
      expect(sentOf("newRound")).toStrictEqual([{ type: "newRound", round: 0 }]);
    });
  });

  describe("join and leave notices", () => {
    const bob: Participant = { id: "bob", name: "Bob", isObserver: false, vote: null };
    const notices = () => screen.getByRole("log", { name: "Who joined or left" });

    afterEach(() => vi.useRealTimers());

    it("does not announce the people already in the room when you arrive", async () => {
      await renderInRoom(state({ participants: { me: me(), bob } }));
      expect(notices()).toBeEmptyDOMElement();
    });

    it("says who joined and who left, then clears after four seconds", async () => {
      await renderInRoom();
      vi.useFakeTimers();
      act(() => socket().receive(state({ participants: { me: me(), bob } })));
      expect(notices()).toHaveTextContent("Bob joined");

      act(() => {
        vi.advanceTimersByTime(2000);
      });
      act(() => socket().receive(state()));
      expect(notices()).toHaveTextContent("Bob joinedBob left");

      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(notices()).toHaveTextContent(/^Bob left$/);
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(notices()).toBeEmptyDOMElement();
    });
  });

  describe("copy link", () => {
    function mockClipboard(writeText: () => Promise<void>) {
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    }

    it("says copied once the link is on the clipboard", async () => {
      const user = userEvent.setup();
      const writeText = vi.fn(() => Promise.resolve());
      mockClipboard(writeText);
      await renderInRoom();

      await user.click(screen.getByRole("button", { name: "Copy link" }));

      expect(writeText).toHaveBeenCalledWith(window.location.href);
      expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
      expect(screen.getByText("Room link copied to clipboard")).toBeInTheDocument();
    });

    it("restarts the copied window on a second click instead of resetting early", async () => {
      mockClipboard(() => Promise.resolve());
      await renderInRoom();
      vi.useFakeTimers();
      try {
        const click = (name: string) =>
          act(async () => fireEvent.click(screen.getByRole("button", { name })));

        await click("Copy link");
        act(() => {
          vi.advanceTimersByTime(1500);
        });
        await click("Copied");
        act(() => {
          vi.advanceTimersByTime(1000);
        });
        expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();

        act(() => {
          vi.advanceTimersByTime(1000);
        });
        expect(screen.getByRole("button", { name: "Copy link" })).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it("says it could not copy when the browser blocks the clipboard", async () => {
      const user = userEvent.setup();
      mockClipboard(() => Promise.reject(new Error("NotAllowedError")));
      await renderInRoom();

      await user.click(screen.getByRole("button", { name: "Copy link" }));

      expect(screen.queryByText("Copied")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Copy failed" })).toBeInTheDocument();
      expect(screen.getByText(/couldn’t copy the link/i)).toBeInTheDocument();
    });

    it("says it could not copy when the clipboard is unavailable", async () => {
      const user = userEvent.setup();
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
      await renderInRoom();

      await user.click(screen.getByRole("button", { name: "Copy link" }));

      expect(screen.queryByText("Copied")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Copy failed" })).toBeInTheDocument();
    });
  });

  describe("accessibility", () => {
    it("announces the phase politely, without cutting off the screen reader", async () => {
      await renderInRoom();
      const announcer = screen.getByText("Voting in progress");
      expect(announcer).toHaveAttribute("aria-live", "polite");

      act(() => socket().receive(state({ phase: "revealed" })));
      expect(announcer).toHaveTextContent("Cards revealed");
    });

    it("has no axe violations on the join form", async () => {
      const { container } = render(<RoomPage id="abc123" />);
      await expectNoAxeViolations(container);
    });

    it("has no axe violations while voting, with a card picked", async () => {
      await renderInRoom(
        state({ participants: { me: me({ vote: "5" }), bob: me({ id: "bob", name: "Bob" }) } }),
      );
      await expectNoAxeViolations(document.body);
    });

    it("has no axe violations once the cards are flipped", async () => {
      await renderInRoom(
        state({
          phase: "revealed",
          participants: { me: me({ vote: "5" }), bob: me({ id: "bob", name: "Bob", vote: "8" }) },
        }),
      );
      await expectNoAxeViolations(document.body);
    });
  });
});
