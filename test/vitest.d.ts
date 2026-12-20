import type { ModuleMockFactory, ModuleMockOptions } from "bun:test";

declare module "vitest" {
  interface VitestUtils {
    mock: (id: string, factory?: ModuleMockFactory | ModuleMockOptions) => void;
  }
}
