import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ClientMessage } from "../../lib/types";
import { RoundName } from "./RoundName";

function renderName(topic = "") {
  const send = vi.fn<(message: ClientMessage) => void>();
  const view = render(<RoundName topic={topic} send={send} />);
  return { send, field: screen.getByRole("textbox", { name: "Round name" }), ...view };
}

describe("the round name field", () => {
  it("asks what the room is estimating until someone names the round", () => {
    expect.hasAssertions();
    const { field } = renderName();
    expect(field).toHaveValue("");
    expect(field).toHaveAttribute("placeholder", "What are we estimating?");
    expect(field).toHaveAttribute("maxlength", "80");
  });

  it("shows the room's name and follows changes from other people", () => {
    expect.hasAssertions();
    const { field, rerender, send } = renderName("Login page");
    expect(field).toHaveValue("Login page");
    rerender(<RoundName topic="Sign-up form" send={send} />);
    expect(field).toHaveValue("Sign-up form");
  });

  it("names the round when you press Enter", async () => {
    expect.hasAssertions();
    const { field, send } = renderName();
    await userEvent.type(field, "Login page{Enter}");
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: "setTopic", topic: "Login page" });
    expect(field).not.toHaveFocus();
  });

  it("names the round when you click away", async () => {
    expect.hasAssertions();
    const { field, send } = renderName("Login");
    await userEvent.type(field, " page");
    await userEvent.tab();
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: "setTopic", topic: "Login page" });
  });

  it("puts the name back without sending when you press Escape", async () => {
    expect.hasAssertions();
    const { field, send } = renderName("Login page");
    await userEvent.clear(field);
    await userEvent.type(field, "Oops{Escape}");
    expect(field).toHaveValue("Login page");
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps editing while Enter confirms a word on a Japanese, Chinese or Korean keyboard", () => {
    expect.hasAssertions();
    const { field, send } = renderName();
    field.focus();
    fireEvent.change(field, { target: { value: "ログイン" } });
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    expect(field).toHaveFocus();
    expect(send).not.toHaveBeenCalled();
  });

  it("sends nothing when the name hasn't changed", async () => {
    expect.hasAssertions();
    const { field, send } = renderName("Login page");
    await userEvent.type(field, "  {Enter}");
    expect(send).not.toHaveBeenCalled();
  });
});
