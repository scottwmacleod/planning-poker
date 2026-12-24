import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { expectNoAxeViolations } from "../../test/axe";
import { HowItWorks } from "./HowItWorks";

describe("how it works", () => {
  it("starts closed and opens to the steps and shortcuts", async () => {
    expect.hasAssertions();
    const user = userEvent.setup();
    const { container } = render(<HowItWorks />);
    const summary = screen.getByText("How it works");
    expect(container.querySelector("details")).not.toHaveAttribute("open");

    await user.click(summary);
    expect(container.querySelector("details")).toHaveAttribute("open");
    expect(screen.getByRole("list", { name: "steps" })).toHaveTextContent(
      "Share the room link with your team.",
    );
    expect(
      within(screen.getByRole("list", { name: "keyboard shortcuts" })).getByText("F"),
    ).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it("pads the toggle to a 44px tap target on touch screens", () => {
    render(<HowItWorks />);
    expect(screen.getByText("How it works")).toHaveClass("py-space-3");
  });
});
