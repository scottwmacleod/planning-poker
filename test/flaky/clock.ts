import { act } from "@testing-library/react";
import { vi } from "vitest";

export function numbers(seed: number): (below: number) => number {
  let value = seed;
  return (below) => {
    value = (value * 48_271) % 2_147_483_647;
    return value % below;
  };
}

async function finishPromises(ticks = 4): Promise<void> {
  await Promise.resolve();
  if (ticks > 1) await finishPromises(ticks - 1);
}

async function waitUntil(end: number): Promise<void> {
  if (Date.now() >= end) return;
  act(() => {
    vi.advanceTimersToNextTimer();
  });
  await finishPromises();
  await waitUntil(end);
}

export async function wait(ms: number): Promise<void> {
  setTimeout(vi.fn<() => void>(), ms);
  await waitUntil(Date.now() + ms);
}
