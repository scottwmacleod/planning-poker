import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { Participant } from "../../lib/types";
import VoteResults from "./VoteResults";

function player(id: string, vote: string | null, name = `Player ${id}`): Participant {
  return { id, name, isSpectator: false, vote };
}

function spectator(id: string): Participant {
  return { id, name: `Spectator ${id}`, isSpectator: true, vote: null };
}

function renderResults(
  participants: Record<string, Participant>,
  extra: { deck?: "fibonacci" | "tshirt"; onNewRound?: () => void } = {},
) {
  return render(
    <VoteResults
      participants={participants}
      deck={extra.deck ?? "fibonacci"}
      onNewRound={extra.onNewRound ?? (() => {})}
    />,
  );
}

const cards = () => screen.getAllByRole("img");

describe("VoteResults motion", () => {
  it("grows each distribution bar after the dealt cards, and presses new round", () => {
    const { container } = renderResults({
      a: player("a", "5"),
      b: player("b", "8"),
      c: player("c", "5"),
      d: player("d", "5"),
    });
    const bars = container.querySelectorAll("li .bar-grow");
    expect(bars).toHaveLength(2);
    expect((bars[0] as HTMLElement).style.getPropertyValue("--n")).toBe("4");
    expect((bars[1] as HTMLElement).style.getPropertyValue("--n")).toBe("5");
    expect(screen.getByRole("button", { name: "New round" })).toHaveClass("press");
  });
});

describe("VoteResults", () => {
  describe("face-up cards", () => {
    it("renders one card per voter with a name under it", () => {
      renderResults({ a: player("a", "5", "Dev"), b: player("b", "5", "QA") });
      expect(screen.getByRole("img", { name: "Dev: 5" })).toBeInTheDocument();
      expect(screen.getByRole("img", { name: "QA: 5" })).toBeInTheDocument();
      expect(screen.getByText("Dev")).toHaveClass("text-ink-muted");
    });

    it("sorts cards low to high in deck order", () => {
      renderResults({
        a: player("a", "13"),
        b: player("b", "3"),
        c: player("c", "?"),
        d: player("d", "5"),
      });
      expect(cards().map((c) => c.getAttribute("aria-label"))).toEqual([
        "Player b: 3",
        "Player d: 5",
        "Player a: 13",
        "Player c: ?",
      ]);
    });

    it("excludes spectators", () => {
      renderResults({ a: player("a", "5"), s: spectator("s") });
      expect(screen.queryByText("Spectator s")).not.toBeInTheDocument();
    });

    it("shows a dashed − card for players who did not vote", () => {
      renderResults({ a: player("a", "5"), b: player("b", null, "Ops") });
      const card = screen.getByRole("img", { name: "Ops: no vote" });
      expect(card).toHaveClass("border-dashed");
      expect(card).toHaveTextContent("−");
      expect(screen.getByText("Ops")).toBeInTheDocument();
    });

    it("cards are numbered in order for the deal-in stagger", () => {
      renderResults({ a: player("a", "3"), b: player("b", "5"), c: player("c", "8") });
      expect(cards().map((c) => c.style.getPropertyValue("--i"))).toEqual(["0", "1", "2"]);
      for (const c of cards()) expect(c).toHaveClass("deal-in");
    });
  });

  describe("outliers", () => {
    it("marks a vote far from the most common one with amber styling, a label and an accessible name", () => {
      renderResults({
        a: player("a", "3", "Dev"),
        b: player("b", "3", "QA"),
        c: player("c", "13", "Ops"),
      });

      const high = screen.getByRole("img", { name: "Ops: 13, outlier high" });
      expect(high).toHaveClass("border-ink-muted", "bg-ink/5", "text-ink-muted");
      expect(screen.getByRole("img", { name: "Dev: 3" })).not.toHaveClass("border-ink-muted");
      expect(screen.getByText("↑ High")).toBeInTheDocument();
    });

    it("marks nobody in a room of two", () => {
      renderResults({ a: player("a", "1"), b: player("b", "21") });
      expect(screen.queryByText(/outlier|↑|↓/u)).not.toBeInTheDocument();
    });
  });

  describe("summary", () => {
    it("leads with the single most common card", () => {
      renderResults({ a: player("a", "5"), b: player("b", "5"), c: player("c", "8") });
      expect(screen.getByRole("heading", { name: "Result: 5" })).toBeInTheDocument();
    });

    it("leads with the split when votes tie", () => {
      renderResults({ a: player("a", "5"), b: player("b", "8") });
      expect(screen.getByRole("heading", { name: "Split: 5 vs 8" })).toBeInTheDocument();
    });

    it("says nobody voted when nobody did", () => {
      renderResults({ a: player("a", null) });
      expect(screen.getByRole("heading", { name: "No votes" })).toBeInTheDocument();
    });

    it("reports range and turnout under the result", () => {
      renderResults({
        a: player("a", "3"),
        b: player("b", "5"),
        c: player("c", "5"),
        d: player("d", "13"),
        e: player("e", null),
      });
      expect(screen.getByText(/voted/u)).toHaveTextContent("Range 3–13 · 4 of 5 voted");
    });

    it("draws bars from four votes up and highlights the single most common", () => {
      renderResults({
        a: player("a", "5"),
        b: player("b", "5"),
        c: player("c", "8"),
        d: player("d", "3"),
      });
      const five = screen.getByText("×2").closest("li")!;
      expect(five).toHaveTextContent("5");
      expect(five.querySelector(".bg-signal-ink")).toBeInTheDocument();
      expect(screen.getAllByText("×1")).toHaveLength(2);
    });

    it("leaves out the bars below four votes", () => {
      renderResults({ a: player("a", "5"), b: player("b", "5"), c: player("c", "8") });
      expect(screen.queryByText(/×/u)).not.toBeInTheDocument();
    });
  });

  it("calls onNewRound from the new round button", async () => {
    const onNewRound = vi.fn();
    renderResults({ a: player("a", "5") }, { onNewRound });
    const button = screen.getByRole("button", { name: "New round" });
    expect(button).toHaveClass("bg-ink", "text-ground");
    await userEvent.click(button);
    expect(onNewRound).toHaveBeenCalledOnce();
  });
});
