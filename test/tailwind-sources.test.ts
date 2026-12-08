// @vitest-environment node

import { describe, expect, it } from "vitest";

const css = await Bun.file(new URL("../src/index.css", import.meta.url)).text();

describe("tailwind sources in index.css", () => {
  it("skips the agent skills' docs, so words in them never become shipped CSS", () => {
    expect(css).toContain('@source not "../.claude";');
  });
});
