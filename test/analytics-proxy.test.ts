// @vitest-environment node
import { describe, expect, it } from "vitest";

import vercel from "../vercel.json" with { type: "json" };

interface Rewrite {
  source: string;
  destination: string;
}

function isRewrite(rule: unknown): rule is Rewrite {
  return (
    typeof rule === "object" &&
    rule !== null &&
    "source" in rule &&
    typeof rule.source === "string" &&
    "destination" in rule &&
    typeof rule.destination === "string"
  );
}

function rewrites(): Rewrite[] {
  const rules: unknown[] = vercel.rewrites;
  return rules.filter((rule) => isRewrite(rule));
}

function vercelPattern(source: string): RegExp {
  const pattern = source
    .split("/")
    .map((segment) => {
      const named = /^:(?<name>\w+)(?:\((?<regex>.*)\)|(?<star>\*))?$/u.exec(segment)?.groups;
      const unnamed = /^\((?<regex>.*)\)$/u.exec(segment)?.groups?.regex;
      if (unnamed !== undefined) return `(?:${unnamed})`;
      if (named === undefined) return segment.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
      if (named.regex !== undefined) return `(?<${named.name}>${named.regex})`;
      if (named.star !== undefined) return `(?<${named.name}>[^/]+(?:/[^/]+)*)?`;
      return `(?<${named.name}>[^/]+)`;
    })
    .join("/");
  return new RegExp(`^${pattern}$`, "u");
}

function rewrite(rules: Rewrite[], url: string): string | null {
  for (const rule of rules) {
    const match = vercelPattern(rule.source).exec(url);
    if (match !== null) {
      const groups = match.groups ?? {};
      return rule.destination.replaceAll(
        /:(?<name>\w+)\*?/gu,
        (_, name: string) => groups[name] ?? "",
      );
    }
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
    expect.hasAssertions();
    expect(rewrite(rewrites(), url)).toBe(target);
  });
});
