import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DECKS } from "../../lib/types";
import CardDeck from "./CardDeck";

const defaultProps = {
  deck: "fibonacci" as const,
  selectedCard: null,
  onVote: vi.fn<(value: string) => void>(),
  onUnvote: vi.fn<() => void>(),
  onChangeDeck: vi.fn<(deck: string) => void>(),
  disabled: false,
};

describe("CardDeck", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("press feedback", () => {
    it("gives every card the shared press class", () => {
      render(<CardDeck {...defaultProps} />);
      DECKS.fibonacci.forEach((card) => {
        expect(screen.getByRole("button", { name: String(card) })).toHaveClass("press");
      });
    });
  });

  describe("card rendering", () => {
    it("renders all fibonacci cards", () => {
      render(<CardDeck {...defaultProps} />);
      DECKS.fibonacci.forEach((card) => {
        expect(screen.getByRole("button", { name: String(card) })).toBeInTheDocument();
      });
    });

    it("renders all tshirt cards", () => {
      render(<CardDeck {...defaultProps} deck="tshirt" />);
      DECKS.tshirt.forEach((card) => {
        expect(screen.getByRole("button", { name: String(card) })).toBeInTheDocument();
      });
    });

    it("does not render tshirt cards when deck is fibonacci", () => {
      render(<CardDeck {...defaultProps} deck="fibonacci" />);
      expect(screen.queryByRole("button", { name: "XS" })).not.toBeInTheDocument();
    });
  });

  describe("voting", () => {
    it("calls onVote with card value when clicked", async () => {
      render(<CardDeck {...defaultProps} />);
      await userEvent.click(screen.getByRole("button", { name: "5" }));
      expect(defaultProps.onVote).toHaveBeenCalledWith("5");
    });

    it("does not call onVote when disabled", async () => {
      render(<CardDeck {...defaultProps} disabled />);
      await userEvent.click(screen.getByRole("button", { name: "5" }));
      expect(defaultProps.onVote).not.toHaveBeenCalled();
    });

    it("keeps disabled cards reachable, says they are unavailable and fades them", async () => {
      render(<CardDeck {...defaultProps} disabled />);
      const five = screen.getByRole("button", { name: "5" });
      expect(five).toHaveAttribute("aria-disabled", "true");
      expect(five).toHaveClass("data-disabled:opacity-40");
      five.focus();
      await userEvent.keyboard("{Enter}");
      expect(defaultProps.onVote).not.toHaveBeenCalled();
    });

    it("takes the vote back when the selected card is pressed again", async () => {
      render(<CardDeck {...defaultProps} selectedCard="5" />);
      await userEvent.click(screen.getByRole("button", { name: "5" }));
      expect(defaultProps.onUnvote.mock.calls).toStrictEqual([[]]);
      expect(defaultProps.onVote).not.toHaveBeenCalled();
    });

    it("selected card uses the signal tint and a signal-ink ring inside its border, so the value never shifts when picked", () => {
      render(<CardDeck {...defaultProps} selectedCard="5" />);
      const card = screen.getByRole("button", { name: "5" });
      expect(card).toHaveAttribute("aria-pressed", "true");
      expect(card).toHaveClass(
        "bg-signal-ink/10",
        "border-signal-ink",
        "inset-ring",
        "inset-ring-signal-ink",
      );
      expect(card.className).not.toMatch(/\bborder-2\b/u);
    });

    it("unselected cards are outlined game pieces", () => {
      render(<CardDeck {...defaultProps} selectedCard="5" />);
      const card = screen.getByRole("button", { name: "3" });
      expect(card).toHaveAttribute("aria-pressed", "false");
      expect(card).toHaveClass("sm-piece");
      expect(card).not.toHaveClass("bg-signal-ink/10");
    });

    it("no card selected when selectedCard is null", () => {
      render(<CardDeck {...defaultProps} selectedCard={null} />);
      DECKS.fibonacci.forEach((card) => {
        expect(screen.getByRole("button", { name: String(card) })).toHaveAttribute(
          "aria-pressed",
          "false",
        );
      });
      expect(screen.queryByText(/You voted/)).not.toBeInTheDocument();
    });

    it("marks the selected card with a + sign that is hidden from screen readers", () => {
      render(<CardDeck {...defaultProps} selectedCard="5" />);
      const sign = screen.getByRole("button", { name: "5" }).querySelector('[aria-hidden="true"]');
      expect(sign).toHaveTextContent("+");
    });

    it("says which card you voted for below the deck", () => {
      render(<CardDeck {...defaultProps} selectedCard="8" />);
      expect(screen.getByText(/You voted 8/)).toHaveTextContent("+ You voted 8");
    });
  });

  describe("keyboard navigation", () => {
    const card = (name: string) => screen.getByRole("button", { name });

    it("puts the cards in one named ui-sdk toggle group", () => {
      render(<CardDeck {...defaultProps} />);
      const group = screen.getByRole("group", { name: "Cards" });
      expect(group).toHaveAttribute("data-slot", "toggle-group");
      expect(group).toContainElement(card("5"));
    });

    it("makes only one card a tab stop, starting at the first card", () => {
      render(<CardDeck {...defaultProps} />);
      expect(card("1")).toHaveAttribute("tabindex", "0");
      expect(card("3")).toHaveAttribute("tabindex", "-1");
    });

    it("makes the selected card the tab stop", () => {
      render(<CardDeck {...defaultProps} selectedCard="8" />);
      expect(card("8")).toHaveAttribute("tabindex", "0");
      expect(card("1")).toHaveAttribute("tabindex", "-1");
    });

    it("moves focus to the next card with the right arrow", async () => {
      render(<CardDeck {...defaultProps} />);
      card("1").focus();
      await userEvent.keyboard("{ArrowRight}");
      expect(card("2")).toHaveFocus();
      expect(card("2")).toHaveAttribute("tabindex", "0");
      expect(card("1")).toHaveAttribute("tabindex", "-1");
    });

    it("moves focus to the previous card with the left arrow", async () => {
      render(<CardDeck {...defaultProps} />);
      card("5").focus();
      await userEvent.keyboard("{ArrowLeft}");
      expect(card("3")).toHaveFocus();
    });

    it("wraps from the last card to the first and back", async () => {
      render(<CardDeck {...defaultProps} />);
      card("?").focus();
      await userEvent.keyboard("{ArrowRight}");
      expect(card("1")).toHaveFocus();
      await userEvent.keyboard("{ArrowLeft}");
      expect(card("?")).toHaveFocus();
    });

    it("jumps to the first and last cards with Home and End", async () => {
      render(<CardDeck {...defaultProps} />);
      card("5").focus();
      await userEvent.keyboard("{End}");
      expect(card("?")).toHaveFocus();
      await userEvent.keyboard("{Home}");
      expect(card("1")).toHaveFocus();
    });

    it("does not vote when moving focus", async () => {
      render(<CardDeck {...defaultProps} />);
      card("1").focus();
      await userEvent.keyboard("{ArrowRight}{ArrowRight}");
      expect(defaultProps.onVote).not.toHaveBeenCalled();
    });

    it("votes for the focused card with Enter and Space", async () => {
      render(<CardDeck {...defaultProps} />);
      card("1").focus();
      await userEvent.keyboard("{ArrowRight}{Enter}");
      expect(defaultProps.onVote).toHaveBeenLastCalledWith("2");
      await userEvent.keyboard("{ArrowRight} ");
      expect(defaultProps.onVote).toHaveBeenLastCalledWith("3");
    });
  });

  describe("deck switching", () => {
    it("calls onChangeDeck when fibonacci button clicked", async () => {
      render(<CardDeck {...defaultProps} deck="tshirt" />);
      await userEvent.click(screen.getByRole("button", { name: "Fibonacci" }));
      expect(defaultProps.onChangeDeck).toHaveBeenCalledWith("fibonacci");
    });

    it("calls onChangeDeck when t-shirt button clicked", async () => {
      render(<CardDeck {...defaultProps} deck="fibonacci" />);
      await userEvent.click(screen.getByRole("button", { name: "T-shirt" }));
      expect(defaultProps.onChangeDeck).toHaveBeenCalledWith("tshirt");
    });

    it("is one tab stop: arrows move between decks and Enter switches", async () => {
      render(<CardDeck {...defaultProps} deck="fibonacci" />);
      const group = screen.getByRole("group", { name: "Card deck" });
      expect(group).toHaveAttribute("data-slot", "toggle-group");
      await userEvent.tab();
      expect(screen.getByRole("button", { name: "Fibonacci" })).toHaveFocus();
      await userEvent.keyboard("{ArrowRight}");
      expect(screen.getByRole("button", { name: "T-shirt" })).toHaveFocus();
      expect(defaultProps.onChangeDeck).not.toHaveBeenCalled();
      await userEvent.keyboard("{Enter}");
      expect(defaultProps.onChangeDeck).toHaveBeenCalledWith("tshirt");
      await userEvent.tab();
      expect(screen.getByRole("button", { name: "Fibonacci" })).not.toHaveFocus();
      expect(screen.getByRole("button", { name: "T-shirt" })).not.toHaveFocus();
    });

    it("marks the active deck with the accent tint, like the role switch", () => {
      render(<CardDeck {...defaultProps} deck="fibonacci" />);
      expect(screen.getByRole("button", { name: "Fibonacci" })).toHaveClass(
        "bg-signal-ink/10",
        "text-signal-ink",
        "min-h-11",
      );
      expect(screen.getByRole("button", { name: "T-shirt" })).not.toHaveClass("bg-signal-ink/10");
    });
  });
});
