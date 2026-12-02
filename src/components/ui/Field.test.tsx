import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import Field from "./Field";

describe("Field", () => {
  it("labels its input in sentence case", () => {
    render(<Field id="room-id" label="Room id" placeholder="e.g. abc12345" />);
    const input = screen.getByLabelText("Room id");
    expect(input).toHaveAttribute("id", "room-id");
    expect(input).toHaveAttribute("placeholder", "e.g. abc12345");
    expect(screen.getByText("Room id")).toHaveClass("text-sm", "text-ink-muted");
  });

  it("is ui-sdk's field, so clicking the label focuses the input", async () => {
    render(<Field id="room-id" label="Room id" />);
    const input = screen.getByRole("textbox", { name: "Room id" });
    expect(input.closest('[data-slot="field"]')).not.toBeNull();
    await userEvent.click(screen.getByText("Room id"));
    expect(input).toHaveFocus();
  });

  it("uses the shared input style", () => {
    render(<Field id="player-name" label="Your name" />);
    expect(screen.getByLabelText("Your name")).toHaveClass(
      "rounded-1",
      "border-control-line",
      "focus-ring",
    );
  });
});
