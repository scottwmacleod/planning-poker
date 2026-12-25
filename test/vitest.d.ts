import type { ModuleMockFactory, ModuleMockOptions } from "bun:test";

declare module "vitest" {
  interface VitestUtils {
    mock: (id: string | Promise<unknown>, factory?: ModuleMockFactory | ModuleMockOptions) => void;
  }
}
