/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly NEXT_PUBLIC_ROOM_SERVER_HOST?: string;
  readonly NEXT_PUBLIC_PARTYKIT_HOST?: string;
}

declare module "*/sm-posthog.js" {
  export function startPostHog(config: {
    token: string;
    product: string;
    options?: Record<string, unknown>;
  }): void;
  export function capture(event: string, properties?: Record<string, unknown>): void;
}
