import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import Field from "./Field";

describe("Field", () => {
  it("labels its input", () => {
    render(<Field id="room-id" label="Room id" placeholder="e.g. abc12345" />);
    const input = screen.getByLabelText("Room id");
    expect(input).toHaveAttribute("id", "room-id");
    expect(input).toHaveAttribute("placeholder", "e.g. abc12345");
  });

  it("focuses the input when its label is clicked", async () => {
    render(<Field id="room-id" label="Room id" />);
    const input = screen.getByRole("textbox", { name: "Room id" });
    await userEvent.click(screen.getByText("Room id"));
    expect(input).toHaveFocus();
  });
});
