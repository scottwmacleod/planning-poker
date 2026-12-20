// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ROOM_PRELOAD_SCRIPT } from "../src/roomPreload";
import vercel from "../vercel.json" with { type: "json" };

const root = path.resolve(__dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

describe("index.html", () => {
  const html = read("index.html");

  it("keeps the title, description and language", () => {
    expect(html).toContain('<html lang="en"');
    expect(html).toContain("<title>planning-poker</title>");
    expect(html).toContain(
      '<meta name="description" content="Real-time planning poker for agile teams"',
    );
  });

  it("links the base copy's p_ icons", () => {
    expect(html).toContain('<link rel="icon" type="image/svg+xml" href="/favicon.svg"');
    expect(html).toContain(
      '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png"',
    );
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png"');
  });

  it("gives shared links a title, a description and a full-size image", () => {
    for (const tag of [
      '<meta property="og:title" content="planning-poker · Estimate together, in real time" />',
      '<meta property="og:url" content="https://planning-poker.scottmacleod.co/" />',
      '<meta property="og:image" content="https://planning-poker.scottmacleod.co/og-image.png" />',
      '<meta property="og:image:width" content="1200" />',
      '<meta property="og:image:height" content="630" />',
      '<meta name="twitter:card" content="summary_large_image" />',
    ]) {
      expect(html).toContain(tag);
    }
    expect(read("public/og-image.png").slice(1, 4)).toBe("PNG");
  });

  it("names one canonical address, so every room link shares as the app", () => {
    expect(html).toContain(
      '<link rel="canonical" href="https://planning-poker.scottmacleod.co/" />',
    );
  });

  it("sets both theme-color metas to the ground colours", () => {
    expect(html).toContain(
      '<meta name="theme-color" content="#0A0A0A" media="(prefers-color-scheme: dark)"',
    );
    expect(html).toContain(
      '<meta name="theme-color" content="#FFFFFF" media="(prefers-color-scheme: light)"',
    );
  });

  it("paints the ground colour before the app mounts", () => {
    expect(html).toMatch(/<body class="[^"]*bg-ground/);
    expect(html).toContain('<script type="module" src="/src/main.tsx"></script>');
  });

  it("loads Vercel Analytics and Speed Insights as deferred scripts, outside the bundle", () => {
    expect(html).toContain('<script defer src="/_vercel/insights/script.js"></script>');
    expect(html).toContain('<script defer src="/_vercel/speed-insights/script.js"></script>');
    const pkg = read("package.json");
    expect(pkg).not.toContain('"@vercel/analytics"');
    expect(pkg).not.toContain('"@vercel/speed-insights"');
  });
});

describe("the loading screen in index.html", () => {
  const html = read("index.html");
  const start = html.indexOf('<div id="root">');
  const screen = html.slice(start, html.indexOf('<script type="module"'));

  it("sits inside #root, so React replaces it on mount", () => {
    expect(start).toBeGreaterThan(-1);
    expect(screen).toContain("</main>");
  });

  it("tells assistive tech the page is busy loading", () => {
    expect(screen).toMatch(/<main\s[^>]*aria-busy="true"/u);
    expect(screen).toMatch(/<p [^>]*role="status"[^>]*>Loading planning-poker…<\/p>/u);
  });

  it("offers nothing to tap or type into before the app is ready", () => {
    expect(screen).not.toMatch(
      /<(?<control>a|button|input|select|textarea)[\s>]|tabindex=|role="button"/u,
    );
  });

  it("shows the same heading and tagline as the home page", () => {
    expect(screen).toContain('<h1 class="mb-space-2 text-4xl">');
    expect(screen).toMatch(
      /<span class="sm-mark"\s*>planning-poker<span class="sm-cursor loading-cursor"/u,
    );
    expect(screen).toContain('<p class="text-ink-muted">Estimate together, in real time</p>');
  });
});

const roomPreloadHash = new Bun.CryptoHasher("sha256").update(ROOM_PRELOAD_SCRIPT).digest("base64");

const headersFor = (source: string) =>
  vercel.headers.find((rule) => rule.source === source)?.headers ?? [];

describe("Vercel config", () => {
  it("serves index.html for every path, so a hard refresh on /room/:id loads the room", () => {
    expect(vercel.rewrites).toContainEqual({ source: "/(.*)", destination: "/index.html" });
  });

  it.each([
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Content-Security-Policy",
      value: `default-src 'none'; script-src 'self' 'sha256-${roomPreloadHash}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' wss://planning-poker.square-poetry-83d1.workers.dev; manifest-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://scottmacleod.co https://www.scottmacleod.co; upgrade-insecure-requests`,
    },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    {
      key: "Permissions-Policy",
      value: "browsing-topics=(), camera=(), geolocation=(), microphone=(), payment=(), usb=()",
    },
  ])("sends $key on every path", (header) => {
    expect(headersFor("/(.*)")).toContainEqual(header);
  });

  it("caches Vite's hashed assets for a year", () => {
    expect(headersFor("/assets/(.*)")).toContainEqual({
      key: "Cache-Control",
      value: "public, max-age=31536000, immutable",
    });
  });
});

describe("self-hosted fonts", () => {
  it("loads the site's Space Grotesk and JetBrains Mono from its own files, not Google", () => {
    const css = read("src/index.css");
    expect(css).toContain('url("./fonts/space-grotesk-core.woff2")');
    expect(css).toContain('url("./fonts/space-grotesk-extended.woff2")');
    expect(css).toContain('url("./fonts/jetbrains-mono-core.woff2")');
    expect(css).toContain('url("./fonts/jetbrains-mono-extended.woff2")');
    expect(read("src/fonts/OFL-space-grotesk.txt")).toContain("SIL OPEN FONT LICENSE");
    expect(read("src/fonts/OFL-jetbrains-mono.txt")).toContain("SIL OPEN FONT LICENSE");
    expect(read("index.html")).not.toContain("fonts.googleapis.com");
  });
});
