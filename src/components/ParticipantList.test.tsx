import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Participant } from "../../lib/types";
import ParticipantList from "./ParticipantList";

function player(id: string, vote: string | null = null): Participant {
  return { id, name: `Player ${id}`, isObserver: false, vote };
}

function observer(id: string): Participant {
  return { id, name: `Observer ${id}`, isObserver: true, vote: null };
}

function row(name: string) {
  return screen.getByText(name).closest("li")!;
}

describe("ParticipantList", () => {
  describe("full mode", () => {
    it("renders all participants", () => {
      render(
        <ParticipantList
          participants={{ a: player("a"), b: player("b") }}
          phase="voting"
          myId="x"
        />,
      );
      expect(screen.getByText("Player a")).toBeInTheDocument();
      expect(screen.getByText("Player b")).toBeInTheDocument();
    });

    it("shows participant count in the label", () => {
      render(
        <ParticipantList
          participants={{ a: player("a"), b: player("b") }}
          phase="voting"
          myId="x"
        />,
      );
      expect(screen.getByText(/participants \(2\)/i)).toBeInTheDocument();
    });

    it('shows a muted "you" after your own name only', () => {
      render(
        <ParticipantList
          participants={{ a: player("a"), b: player("b") }}
          phase="voting"
          myId="a"
        />,
      );
      expect(screen.getAllByText("You")).toHaveLength(1);
      expect(within(row("Player a")).getByText("You")).toBeInTheDocument();
    });
  });

  describe("long names", () => {
    it("exposes a truncated name in full", () => {
      const long = { id: "l", name: "Alexandria Montgomery", isObserver: false, vote: null };
      render(<ParticipantList participants={{ l: long }} phase="voting" myId="x" />);
      const name = screen.getByText("Alexandria Montgomery");
      expect(name).toHaveClass("truncate");
      expect(name).toHaveAttribute("title", "Alexandria Montgomery");
    });
  });

  describe("status signs", () => {
    it('voted shows + with "voted" for screen readers', () => {
      render(<ParticipantList participants={{ a: player("a", "5") }} phase="voting" myId="x" />);
      const r = row("Player a");
      expect(within(r).getByText("+")).toHaveAttribute("aria-hidden", "true");
      expect(r).toHaveTextContent("voted");
      expect(within(r).getByText("voted")).toHaveClass("sr-only");
    });

    it("still thinking shows ~ with text for screen readers", () => {
      render(<ParticipantList participants={{ a: player("a") }} phase="voting" myId="x" />);
      const r = row("Player a");
      expect(within(r).getByText("~")).toHaveAttribute("aria-hidden", "true");
      expect(within(r).getByText("still thinking")).toHaveClass("sr-only");
    });

    it("observer shows · with text for screen readers", () => {
      render(<ParticipantList participants={{ s: observer("s") }} phase="voting" myId="x" />);
      const r = row("Observer s");
      expect(within(r).getByText("·")).toHaveAttribute("aria-hidden", "true");
      expect(within(r).getByText("Observing")).toBeInTheDocument();
    });

    it("voted card values stay hidden while voting", () => {
      render(<ParticipantList participants={{ a: player("a", "8") }} phase="voting" myId="x" />);
      expect(screen.queryByText("8")).not.toBeInTheDocument();
    });
  });

  describe("after reveal", () => {
    it('shows the vote on the right with "voted 8" for screen readers', () => {
      render(<ParticipantList participants={{ a: player("a", "8") }} phase="revealed" myId="x" />);
      const r = row("Player a");
      expect(within(r).getByText("8")).toBeInTheDocument();
      expect(r).toHaveTextContent("voted 8");
    });

    it('shows − and "no vote" for a player who did not vote', () => {
      render(<ParticipantList participants={{ a: player("a", null) }} phase="revealed" myId="x" />);
      const r = row("Player a");
      expect(within(r).getByText("−")).toHaveAttribute("aria-hidden", "true");
      expect(within(r).getByText("No vote")).toBeInTheDocument();
      expect(within(r).getByText("did not vote")).toHaveClass("sr-only");
    });

    it("observers still read as observing", () => {
      render(<ParticipantList participants={{ s: observer("s") }} phase="revealed" myId="x" />);
      expect(within(row("Observer s")).getByText("Observing")).toBeInTheDocument();
    });
  });

  describe("compact mode", () => {
    it("renders participants as chips with the same signs", () => {
      render(
        <ParticipantList
          participants={{ a: player("a", "5"), b: player("b"), s: observer("s") }}
          phase="voting"
          myId="x"
          compact
        />,
      );
      expect(within(row("Player a")).getByText("+")).toBeInTheDocument();
      expect(within(row("Player a")).getByText("voted")).toBeInTheDocument();
      expect(within(row("Player b")).getByText("~")).toBeInTheDocument();
      expect(within(row("Player b")).getByText("still thinking")).toBeInTheDocument();
      expect(within(row("Observer s")).getByText("·")).toBeInTheDocument();
      expect(within(row("Observer s")).getByText("Observing")).toBeInTheDocument();
    });

    it("does not render the participants label", () => {
      render(<ParticipantList participants={{ a: player("a") }} phase="voting" myId="x" compact />);
      expect(screen.queryByText(/Participants/i)).not.toBeInTheDocument();
    });

    it('marks yourself with "you"', () => {
      render(<ParticipantList participants={{ a: player("a") }} phase="voting" myId="a" compact />);
      expect(screen.getByText("You")).toBeInTheDocument();
    });

    it("keeps the hidden status words inside the strip, so they can't widen the page", () => {
      render(<ParticipantList participants={{ a: player("a") }} phase="voting" myId="x" compact />);
      expect(screen.getByRole("list")).toHaveClass("relative", "overflow-x-auto");
    });
  });
});
