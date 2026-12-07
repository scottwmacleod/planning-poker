// @vitest-environment node

import { describe, expect, it } from "vitest";

const css = await Bun.file(new URL("../src/index.css", import.meta.url)).text();

describe("touch styles in index.css", () => {
  it("lets a quick second tap on a card or button land as a tap, not a double-tap zoom", () => {
    expect(css).toMatch(/button,\s*\[role="button"\]\s*\{[^}]*touch-action:\s*manipulation/u);
  });

  it("drops the grey tap flash so the button's own pressed state shows", () => {
    expect(css).toMatch(
      /button,\s*\[role="button"\]\s*\{[^}]*-webkit-tap-highlight-color:\s*transparent/u,
    );
  });
});
