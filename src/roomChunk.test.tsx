import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "./App";

vi.mock(import("./pages/Room"), (): { default: never } => {
  throw new TypeError("Failed to fetch dynamically imported module");
});

describe("a room page that can't be downloaded", () => {
  afterEach(() => {
    globalThis.history.replaceState(null, "", "/");
  });

  it("offers to try again, and still reports the error", async () => {
    expect.hasAssertions();
    const report = vi.fn<(error: unknown) => void>();
    vi.stubGlobal("reportError", report);
    globalThis.history.replaceState(null, "", "/room/abc12345");
    render(<App />);
    const notice = await screen.findByRole("status");
    expect(notice).toHaveTextContent("Can’t reach this room.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(report.mock.calls).toStrictEqual([[expect.any(Error)]]);
  });
});
