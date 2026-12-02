import { render, screen } from "@testing-library/react";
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
    expect(screen.getByRole("list", { name: "keyboard shortcuts" })).toHaveTextContent("F");
    await expectNoAxeViolations(container);
  });
});
