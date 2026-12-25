import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { CantReachRoom } from "./CantReachRoom";

const { reloadIfOutdated } = vi.hoisted(() => ({ reloadIfOutdated: vi.fn<() => boolean>() }));
vi.mock(import("../returnVisits"), () => ({ reloadIfOutdated }));

describe("pressing Try again", () => {
  it.each([
    { what: "retries in place on the newest version", isOutdated: false, retries: 1 },
    { what: "loads the new version instead of retrying", isOutdated: true, retries: 0 },
  ])("$what", async ({ isOutdated, retries }) => {
    expect.assertions(1);
    reloadIfOutdated.mockReturnValue(isOutdated);
    const onRetry = vi.fn<() => void>();
    render(<CantReachRoom onRetry={onRetry} />);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(retries);
  });
});
