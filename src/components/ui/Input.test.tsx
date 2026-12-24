import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import Input from "./Input";

describe("Input", () => {
  it("is a text input with the focus ring", () => {
    render(<Input aria-label="name" />);
    const input = screen.getByRole("textbox", { name: "name" });
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveClass("focus-ring");
  });

  it("has a compact size for inline editing, still 16px on phones so iOS doesn't zoom", () => {
    render(<Input aria-label="name" size="sm" className="w-28" />);
    expect(screen.getByRole("textbox", { name: "name" })).toHaveClass(
      "text-base",
      "sm:text-sm",
      "w-28",
    );
  });

  it("uses 16px text at the default size", () => {
    render(<Input aria-label="name" />);
    expect(screen.getByRole("textbox", { name: "name" })).toHaveClass("text-base");
  });

  it("takes focus and typing from the keyboard", async () => {
    render(<Input aria-label="name" />);
    const input = screen.getByRole("textbox", { name: "name" });
    await userEvent.tab();
    expect(input).toHaveFocus();
    await userEvent.keyboard("Alice");
    expect(input).toHaveValue("Alice");
  });
});
