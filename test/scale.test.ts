// @vitest-environment node

import { describe, expect, it } from "vitest";

const ROOT = new URL("../", import.meta.url);
const COLOURS = ["ground", "ink", "ink-muted", "line", "signal-ink"];
const TYPE_SCALE = new Set(["xs", "sm", "base", "2xl", "4xl"]);
const SPACED =
  /(?<![\w-])-?(?:p[xytblrse]?|m[xytblrse]?|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?|top|right|bottom|left)-(?<value>\d+(?:\.\d+)?|\[[^\]]*\])(?![\w./])/gu;
const SIZED =
  /(?<![\w-])text-(?<value>xs|sm|base|lg|\d?xl|display(?:-xl)?|heading|title|subhead|label|lead|body(?:-sm)?|ui(?:-[a-z]+)?|\[[^\]]*\]|\([^)]*\))(?![\w-])/gu;
const COLOUR_PREFIX =
  "(?:bg|text|border(?:-[xytblrse])?|outline|ring|inset-ring|fill|stroke|divide|decoration|caret|accent)";
const COLOUR_LITERAL = /#[\dA-Fa-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(|gradient/gu;
const THEME = /@theme inline \{(?<body>[^}]*--color-\*: initial;[^}]*)\}/u;

async function read(file: string): Promise<string> {
  const text = await Bun.file(new URL(file, ROOT)).text();
  return text;
}

async function sources(): Promise<string[]> {
  const files = await Array.fromAsync(
    new Bun.Glob("src/**/*.{ts,tsx}").scan({ cwd: ROOT.pathname }),
  );
  return files.filter((file) => !/\.test\.tsx?$/u.test(file));
}

async function matches(
  files: string[],
  pattern: RegExp,
  keep: (value: string) => boolean,
): Promise<string[]> {
  const texts = await Promise.all(files.map(async (file) => [file, await read(file)] as const));
  return texts.flatMap(([file, text]) =>
    [...text.matchAll(pattern)]
      .filter((match) => keep(match.groups?.value ?? match[0]))
      .map((match) => `${file}: ${match[0]}`),
  );
}

async function markup(): Promise<string[]> {
  return [...(await sources()), "index.html"];
}

async function themeColours(): Promise<string[]> {
  const body = THEME.exec(await read("src/index.css"))?.groups?.body ?? "";
  return [...body.matchAll(/--color-(?<name>[\w-]+):/gu)].map((match) => match.groups?.name ?? "");
}

async function otherBrandColours(): Promise<string> {
  const core = await read("vendor/base/sm-core.css");
  const names = [...core.matchAll(/--sm-(?<name>[\w-]+):\s*(?:#|rgba)/gu)].map(
    (match) => match.groups?.name ?? "",
  );
  return [...new Set(names)].filter((name) => !COLOURS.includes(name)).join("|");
}

async function offPaletteUses(): Promise<string[]> {
  const others = await otherBrandColours();
  const classes = new RegExp(`(?<![\\w-])${COLOUR_PREFIX}-(?:${others})(?![\\w-])`, "gu");
  const variables = new RegExp(`var\\(--sm-(?:${others})\\)`, "gu");
  const all = [...(await markup()), "src/index.css"];
  return [
    ...(await matches(all, classes, () => true)),
    ...(await matches(all, variables, () => true)),
  ];
}

async function colourLiterals(): Promise<string[]> {
  return matches([...(await sources()), "src/index.css"], COLOUR_LITERAL, () => true);
}

async function undefinedVariables(): Promise<string[]> {
  const corePath = "vendor/base/sm-core.css";
  const files = [...(await sources()), "src/index.css", "vendor/base/sm-tailwind.css", corePath];
  const core = await read(corePath);
  return matches(files, /var\((?<value>--sm-[\w-]+)/gu, (name) => !core.includes(`${name}:`));
}

describe("one spacing scale", () => {
  it("spaces only with the sm spacing tokens, never a raw step", async () => {
    expect.hasAssertions();
    await expect(matches(await markup(), SPACED, (value) => value !== "0")).resolves.toStrictEqual(
      [],
    );
  });
});

describe("one type scale", () => {
  it("sets text at 12, 14, 16, 24 or 36px only", async () => {
    expect.hasAssertions();
    await expect(
      matches(await markup(), SIZED, (size) => !TYPE_SCALE.has(size)),
    ).resolves.toStrictEqual([]);
  });
});

describe("brand variables", () => {
  it("every one the app uses is defined", async () => {
    expect.hasAssertions();
    await expect(undefinedVariables()).resolves.toStrictEqual([]);
  });
});

describe("five colours", () => {
  it("the theme holds exactly five colours", async () => {
    expect.hasAssertions();
    await expect(themeColours()).resolves.toStrictEqual(COLOURS);
  });

  it("no component uses a brand colour outside the five", async () => {
    expect.hasAssertions();
    await expect(offPaletteUses()).resolves.toStrictEqual([]);
  });

  it("has no raw colours or gradients in the app's code", async () => {
    expect.hasAssertions();
    await expect(colourLiterals()).resolves.toStrictEqual([]);
  });
});
