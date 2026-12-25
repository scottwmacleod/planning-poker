// @vitest-environment node
import { describe, expect, it } from "vitest";

import vercel from "../vercel.json" with { type: "json" };

function rewrite(url: string): string | null {
  for (const { source, destination } of vercel.rewrites) {
    const match = new RegExp(`^${source.replace(":path", "")}$`, "u").exec(url);
    if (match !== null) return destination.replace(":path", match[1] ?? "");
  }
  return null;
}

describe("the PostHog proxy at /_sm", () => {
  it.each([
    ["/_sm/e/", "https://us.i.posthog.com/e/"],
    ["/_sm/i/v0/e/", "https://us.i.posthog.com/i/v0/e/"],
    ["/_sm/flags/", "https://us.i.posthog.com/flags/"],
    ["/_sm/static/array.js", "https://us-assets.i.posthog.com/static/array.js"],
    ["/_sm/array/phc_key/config.js", "https://us-assets.i.posthog.com/array/phc_key/config.js"],
    ["/room/abc", "/index.html"],
  ])("sends %s to %s", (url, target) => {
    expect(rewrite(url)).toBe(target);
  });
});
