import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin, UserConfig } from "vite";

import { ROOM_PATH } from "./src/navigation";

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
        const hrefs = JSON.stringify([room.fileName, ...room.imports].map((f) => `/${f}`));
        return [
          {
            tag: "script",
            injectTo: "head-prepend",
            children: `if(${ROOM_PATH}.test(location.pathname))for(const h of ${hrefs}){const l=document.createElement("link");l.rel="modulepreload";l.href=h;document.head.append(l)}`,
          },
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

export default {
  plugins: [react(), tailwindcss(), roomPreload(), preloadCoreFonts()],
  envPrefix: ["VITE_", "NEXT_PUBLIC_"],
  build: { sourcemap: true },
} satisfies UserConfig;
