// @vitest-environment node

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(__dirname, "..", "src/index.css"), "utf8");

describe("motion styles in index.css", () => {
  it("eases with the base copy's ease-out, not a second copy", () => {
    expect(css).not.toMatch(/--ease-out:/);
    expect(css).toContain("var(--sm-ease-out)");
  });

  it("gives .press a 160ms scale-down on :active", () => {
    expect(css).toMatch(/\.press:active:not\(:disabled\)\s*{[^}]*transform:\s*scale\(0\.97\)/);
    expect(css).toMatch(/\.press\s*{[^}]*transition:[^;}]*transform 160ms var\(--sm-ease-out\)/);
  });

  it("deals cards 40ms apart and caps the wait, so a big room still reveals in 300ms", () => {
    expect(css).toMatch(
      /\.deal-in\s*\{[^}]*animation-delay:\s*min\(calc\(var\(--i, 0\) \* 40ms\), 300ms\)/u,
    );
    expect(css).toMatch(
      /\.bar-grow\s*\{[^}]*animation-delay:\s*min\(calc\(var\(--n, 0\) \* 40ms\), 400ms\)/u,
    );
  });

  it("grows distribution bars with scaleX from the left, not width", () => {
    expect(css).toMatch(/@keyframes bar-grow\s*{\s*from\s*{\s*transform:\s*scaleX\(0\)/);
    expect(css).toMatch(/\.bar-grow\s*{[^}]*transform-origin:\s*left/);
  });

  it("keeps the underscore still: no blink here or in the base copy", async () => {
    expect.hasAssertions();
    const core = await Bun.file(new URL("../vendor/base/sm-core.css", import.meta.url)).text();
    expect(css).not.toMatch(/cursor-blink|@keyframes blink/);
    expect(core).not.toMatch(/sm-blink/u);
  });

  const optIn = css.slice(css.indexOf("@media (prefers-reduced-motion: no-preference)"));

  it("never cancels motion under reduced motion, so a stronger selector can't slip past", () => {
    expect(css).not.toMatch(/prefers-reduced-motion:\s*reduce/);
  });

  it("only scales, grows or animates inside the no-preference block", () => {
    const outside = css.replace(optIn, "");
    expect(outside).not.toMatch(/scale\(0\.97\)/);
    expect(outside).not.toMatch(/animation:/);
    expect(outside).not.toMatch(/transition:[^;]*transform/);
    for (const rule of [".deal-in", ".bar-grow", ".notice-out", ".press:active:not(:disabled)"]) {
      expect(optIn).toContain(rule);
    }
  });
});
