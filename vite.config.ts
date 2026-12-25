import { createHash } from "node:crypto";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import type { Plugin, UserConfig } from "vite";

import { RETURN_VISITS } from "./src/returnVisits";
import { removeReturnVisits, serveReturnVisits, workerSource } from "./src/returnVisitWorker";
import { ROOM_CHUNKS_META, ROOM_PRELOAD_SCRIPT } from "./src/roomPreload";
import { roomServerHost, roomServerPreconnect } from "./src/roomServer";
import vercel from "./vercel.json" with { type: "json" };

function roomPreload(): Plugin {
  return {
    name: "room-preload",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, { bundle }) {
        const room = Object.values(bundle ?? {}).find(
          (c) => c.type === "chunk" && c.facadeModuleId?.endsWith("/src/pages/Room.tsx"),
        );
        if (room?.type !== "chunk") throw new Error("room-preload: no Room chunk in the build");
        const hrefs = [room.fileName, ...room.imports].map((f) => `/${f}`).join(",");
        return [
          {
            tag: "meta",
            attrs: { name: ROOM_CHUNKS_META, content: hrefs },
            injectTo: "head-prepend",
          },
          { tag: "script", children: ROOM_PRELOAD_SCRIPT, injectTo: "head-prepend" },
        ];
      },
    },
  };
}

function preconnectRoomServer(): Plugin {
  let href: string | null = null;
  return {
    name: "preconnect-room-server",
    apply: "build",
    configResolved(config) {
      href = roomServerPreconnect(
        roomServerHost(loadEnv(config.mode, config.root, "NEXT_PUBLIC_")),
      );
    },
    transformIndexHtml: {
      order: "post",
      handler() {
        if (href === null) return [];
        return [
          { tag: "link", attrs: { rel: "preconnect", href }, injectTo: "head-prepend" as const },
        ];
      },
    },
  };
}

const CORE_FONTS = [
  /^assets\/space-grotesk-core-[\w-]+\.woff2$/u,
  /^assets\/jetbrains-mono-core-[\w-]+\.woff2$/u,
];

function preloadCoreFonts(): Plugin {
  return {
    name: "preload-core-fonts",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, { bundle }) {
        const files = Object.values(bundle ?? {}).map((file) => file.fileName);
        return CORE_FONTS.map((pattern) => {
          const font = files.find((file) => pattern.test(file));
          if (font === undefined) {
            throw new Error(`preload-core-fonts: no font matching ${pattern} in the build`);
          }
          return {
            tag: "link",
            attrs: {
              rel: "preload",
              href: `/${font}`,
              as: "font",
              type: "font/woff2",
              crossorigin: "",
            },
            injectTo: "head" as const,
          };
        });
      },
    },
  };
}

const KEEP_FOR_MS = 15 * 24 * 60 * 60 * 1000;

function returnVisits(): Plugin {
  const prefix = "poker-";
  return {
    name: "return-visits",
    apply: "build",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const html = bundle["index.html"];
        if (html?.type !== "asset") throw new Error("return-visits: no index.html in the build");
        const files = Object.keys(bundle)
          .filter((file) => /\.(?:js|css)$/u.test(file) || CORE_FONTS.some((f) => f.test(file)))
          .map((file) => `/${file}`);
        files.sort();
        const build = { prefix, files, keepForMs: KEEP_FOR_MS };
        const version = createHash("sha256")
          .update(html.source)
          .update(workerSource(serveReturnVisits, { ...build, version: "" }))
          .update(JSON.stringify(vercel.headers))
          .digest("hex")
          .slice(0, 12);
        const source = RETURN_VISITS.on
          ? workerSource(serveReturnVisits, { ...build, version })
          : workerSource(removeReturnVisits, { prefix });
        this.emitFile({ type: "asset", fileName: "sw.js", source });
      },
    },
  };
}

export default {
  plugins: [
    react(),
    tailwindcss(),
    roomPreload(),
    preconnectRoomServer(),
    preloadCoreFonts(),
    returnVisits(),
  ],
  envPrefix: "NEXT_PUBLIC_",
  build: { sourcemap: true },
} satisfies UserConfig;
