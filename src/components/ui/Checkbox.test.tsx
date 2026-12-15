import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import Checkbox from "./Checkbox";

describe("Checkbox", () => {
  it("is a real checkbox named by its label", async () => {
    render(<Checkbox label="i'm just observing" />);
    const box = screen.getByRole("checkbox", { name: "i'm just observing" });
    expect(box).not.toBeChecked();
    await userEvent.click(screen.getByText("i'm just observing"));
    expect(box).toBeChecked();
  });

  it("gives the whole label row a 44px tap target, not just the 20px box", () => {
    render(<Checkbox label="observe" />);
    expect(screen.getByText("observe").closest("label")).toHaveClass("min-h-11");
  });

  it("checks and unchecks with Space", async () => {
    render(<Checkbox label="observe" />);
    await userEvent.tab();
    const box = screen.getByRole("checkbox", { name: "observe" });
    expect(box).toHaveFocus();
    await userEvent.keyboard(" ");
    expect(box).toBeChecked();
    await userEvent.keyboard(" ");
    expect(box).not.toBeChecked();
  });

  it("drops the OS look for a square box that matches a selected card", () => {
    render(<Checkbox label="observe" />);
    expect(screen.getByRole("checkbox")).toHaveClass(
      "appearance-none",
      "rounded-1",
      "border-ink-muted/75",
      "checked:border-signal-ink",
      "checked:bg-signal-ink/10",
      "focus-ring",
    );
  });
});
