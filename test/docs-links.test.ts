// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const docs = [
  ...(await Array.fromAsync(new Bun.Glob("*.md").scan({ cwd: root }))),
  ...(await Array.fromAsync(new Bun.Glob("docs/**/*.md").scan({ cwd: root }))),
];

describe("docs links", () => {
  it.each(docs)("%s only links to files that exist", (doc) => {
    const text = readFileSync(path.join(root, doc), "utf8");
    const targets = [...text.matchAll(/\]\(([^)\s]+)\)/g)]
      .map((m) => m[1]!)
      .filter((t) => !/^(https?:|mailto:|#)/.test(t));
    for (const target of targets) {
      const file = decodeURIComponent(target.split("#")[0]!);
      expect(existsSync(path.resolve(root, path.dirname(doc), file)), `${doc} -> ${target}`).toBe(
        true,
      );
    }
  });
});
