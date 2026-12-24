// @vitest-environment node

import { describe, expect, it } from "vitest";

import { fontCharacters } from "./font-coverage";

interface Face {
  readonly family: string;
  readonly file: URL;
  readonly ranges: readonly (readonly [number, number])[];
}

interface Pair {
  readonly core: Face;
  readonly extended: Face;
}

const CSS_FILE = new URL("../src/index.css", import.meta.url);
const SOURCES = new URL("../", import.meta.url);
const LAST_CODE_POINT = 1_114_111;
const LAST_ASCII = 126;
const CORE_BUDGET_BYTES = 14_000;
const FACE = /@font-face\s*\{(?<body>[^}]*)\}/gu;
const RANGE = /U\+(?<from>[\dA-F]+)(?:-(?<to>[\dA-F]+))?/giu;
const FAMILIES = ["Space Grotesk", "JetBrains Mono"];

function parseFace(body: string): Face {
  const family = /font-family:\s*"(?<name>[^"]+)"/u.exec(body)?.groups?.name ?? "";
  const src = /url\("(?<url>[^"]+)"\)/u.exec(body)?.groups?.url ?? "";
  const rangeText = /unicode-range:(?<list>[^;]+);/u.exec(body)?.groups?.list ?? "";
  const ranges = [...rangeText.matchAll(RANGE)].map(({ groups }) => {
    const from = Number.parseInt(groups?.from ?? "", 16);
    const to = groups?.to === undefined ? from : Number.parseInt(groups.to, 16);
    return [from, to] as const;
  });
  return { family, file: new URL(src, CSS_FILE), ranges };
}

async function pair(family: string): Promise<Pair> {
  const css = await Bun.file(CSS_FILE).text();
  const faces = [...css.matchAll(FACE)].map(({ groups }) => parseFace(groups?.body ?? ""));
  const both = faces.filter((face) => face.family === family);
  const core = both.find((face) => face.file.pathname.includes("-core."));
  const extended = both.find((face) => face.file.pathname.includes("-extended."));
  if (core === undefined || extended === undefined) {
    throw new Error(`${family}: needs a core and an extended face`);
  }
  return { core, extended };
}

function covers(face: Face, point: number): boolean {
  return face.ranges.some(([from, to]) => point >= from && point <= to);
}

function overlapsOrGaps({ core, extended }: Pair): number[] {
  const edges = [...core.ranges, ...extended.ranges].flatMap(([from, to]) => [from, to + 1]);
  return [...new Set([0, ...edges])]
    .filter((point) => point <= LAST_CODE_POINT)
    .filter((point) => covers(core, point) === covers(extended, point));
}

async function missingFromCore({ core, extended }: Pair): Promise<number[]> {
  const [coreHas, fullHas] = await Promise.all([
    fontCharacters(core.file),
    fontCharacters(extended.file),
  ]);
  return [...fullHas].filter((point) => covers(core, point) && !coreHas.has(point));
}

async function read(file: string): Promise<string> {
  const text = await Bun.file(new URL(file, SOURCES)).text();
  return text;
}

async function sourceCharacters(): Promise<Set<number>> {
  const files = await Array.fromAsync(
    new Bun.Glob("src/**/*.{ts,tsx}").scan({ cwd: SOURCES.pathname }),
  );
  const kept = [...files.filter((file) => !/\.test\.tsx?$/u.test(file)), "index.html"];
  const texts = await Promise.all(
    kept.map(async (file) => {
      const text = await read(file);
      return text;
    }),
  );
  const points = Array.from(texts.join("\n"), (character) => character.codePointAt(0) ?? 0);
  return new Set(points.filter((point) => point > LAST_ASCII));
}

async function usedOutsideCore({ core, extended }: Pair): Promise<string[]> {
  const [fullHas, used] = await Promise.all([fontCharacters(extended.file), sourceCharacters()]);
  return [...used]
    .filter((point) => fullHas.has(point) && !covers(core, point))
    .map((point) => String.fromCodePoint(point));
}

function coreBytes({ core }: Pair): number {
  return Bun.file(core.file).size;
}

describe("the web fonts", () => {
  it.each(FAMILIES)(
    "%s splits into a core file and an extended file that never overlap",
    async (family) => {
      expect.hasAssertions();
      expect(overlapsOrGaps(await pair(family))).toStrictEqual([]);
    },
  );

  it.each(FAMILIES)(
    "%s core file has every character in its range that the full font has",
    async (family) => {
      expect.hasAssertions();
      await expect(missingFromCore(await pair(family))).resolves.toStrictEqual([]);
    },
  );

  it.each(FAMILIES)("%s core file covers every character the app uses", async (family) => {
    expect.hasAssertions();
    await expect(usedOutsideCore(await pair(family))).resolves.toStrictEqual([]);
  });

  it.each(FAMILIES)("%s core file stays a small subset", async (family) => {
    expect.hasAssertions();
    expect(coreBytes(await pair(family))).toBeLessThan(CORE_BUDGET_BYTES);
  });
});
