import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("../navigation", async (original) => ({
  ...(await original<typeof import("../navigation")>()),
  navigate: push,
}));
vi.mock("nanoid", () => ({ nanoid: () => "newroom1" }));
const prefetchRoom = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../roomChunk", () => ({ prefetchRoom }));

import { expectNoAxeViolations } from "../../test/axe";
import Home from "./Home";

beforeEach(() => {
  push.mockClear();
  prefetchRoom.mockClear();
});

describe("Home page", () => {
  it("has no axe violations", async () => {
    const { container } = render(<Home />);
    await expectNoAxeViolations(container);
  });

  it("stops phones capitalising or correcting the case-sensitive room id", () => {
    render(<Home />);
    const field = screen.getByRole("textbox", { name: "Room id" });
    expect(field).toHaveAttribute("autocapitalize", "none");
    expect(field).toHaveAttribute("autocorrect", "off");
    expect(field).toHaveAttribute("spellcheck", "false");
    expect(field).toHaveAttribute("autocomplete", "off");
    expect(field).toHaveAttribute("enterkeyhint", "go");
  });

  it("titles the page planning-poker", () => {
    render(<Home />);
    expect(screen.getByRole("heading", { level: 1, name: "planning-poker" })).toBeInTheDocument();
  });

  it('creates a room from the "create room" button', async () => {
    render(<Home />);
    const btn = screen.getByRole("button", { name: "Create room" });
    expect(btn).toHaveTextContent("Create room →");
    await userEvent.click(btn);
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/room/newroom1"));
  });

  it("disables join room until an ID is typed", () => {
    render(<Home />);
    const join = screen.getByRole("button", { name: "Join room" });
    expect(join).toBeDisabled();
  });

  it("enables join room once an ID is typed, then joins", async () => {
    render(<Home />);
    await userEvent.type(screen.getByLabelText("Room id"), " abc123 ");
    const join = screen.getByRole("button", { name: "Join room" });
    expect(join).toBeEnabled();
    await userEvent.click(join);
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/room/abc123"));
  });

  it("joins the room a pasted share link points to", async () => {
    expect.hasAssertions();
    render(<Home />);
    await userEvent.click(screen.getByLabelText("Room id"));
    await userEvent.paste("https://planning-poker.scottmacleod.co/room/abc12345?x=1#top");
    await userEvent.click(screen.getByRole("button", { name: "Join room" }));
    await vi.waitFor(() => {
      expect(push).toHaveBeenCalledWith("/room/abc12345");
    });
  });

  it("joins the room in a link pasted without the https part", async () => {
    expect.hasAssertions();
    render(<Home />);
    await userEvent.click(screen.getByLabelText("Room id"));
    await userEvent.paste("planning-poker.scottmacleod.co/room/abc12345/");
    await userEvent.click(screen.getByRole("button", { name: "Join room" }));
    await vi.waitFor(() => {
      expect(push).toHaveBeenCalledWith("/room/abc12345");
    });
  });

  it("treats a whitespace-only ID as empty", async () => {
    render(<Home />);
    await userEvent.type(screen.getByLabelText("Room id"), "   ");
    const join = screen.getByRole("button", { name: "Join room" });
    expect(join).toBeDisabled();
  });

  it("puts the sm_ credit in the footer, opening scottmacleod.co in a new tab", () => {
    render(<Home />);
    const link = screen.getByRole("link", {
      name: "Shipped by sm_, scottmacleod.co (opens in a new tab)",
    });
    expect(link).toHaveClass("sm-credit");
    expect(link).toHaveAttribute("href", "https://scottmacleod.co");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener");
    expect(link).toHaveTextContent("shipped by sm");
    expect(link.querySelector('.sm-mark .sm-cursor[aria-hidden="true"]')).not.toBeNull();
    expect(link.closest("footer")).not.toBeNull();
  });

  it("fetches the room chunk straight after showing in a browser that can't say when it's idle", () => {
    vi.useFakeTimers();
    try {
      render(<Home />);
      expect(prefetchRoom).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(prefetchRoom).toHaveBeenCalledWith();
    } finally {
      vi.useRealTimers();
    }
  });

  it("fetches the room chunk when someone points at create or focuses the room id", async () => {
    render(<Home />);
    await userEvent.hover(screen.getByRole("button", { name: /Create room/ }));
    expect(prefetchRoom).toHaveBeenCalled();
    prefetchRoom.mockClear();
    screen.getByRole("textbox", { name: "Room id" }).focus();
    expect(prefetchRoom).toHaveBeenCalled();
  });
  it("explains how planning poker works", () => {
    render(<Home />);
    expect(screen.getByText("How it works")).toBeInTheDocument();
  });
});
