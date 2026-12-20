interface RoomServerEnv {
  NEXT_PUBLIC_ROOM_SERVER_HOST?: string;
  NEXT_PUBLIC_PARTYKIT_HOST?: string;
}

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/u;

export function roomServerHost(env: RoomServerEnv): string {
  return env.NEXT_PUBLIC_ROOM_SERVER_HOST ?? env.NEXT_PUBLIC_PARTYKIT_HOST ?? "localhost:1999";
}

export function roomServerPreconnect(host: string): string | null {
  return LOCAL_HOST.test(host) ? null : `https://${host}`;
}
