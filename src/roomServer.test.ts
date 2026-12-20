import { describe, expect, it } from "vitest";

import { roomServerHost, roomServerPreconnect } from "./roomServer";

describe("room server host", () => {
  it("reads the room server host from the environment", () => {
    expect(roomServerHost({ NEXT_PUBLIC_ROOM_SERVER_HOST: "rooms.example.dev" })).toBe(
      "rooms.example.dev",
    );
  });

  it("falls back to the old variable name, then to the local room server", () => {
    expect(roomServerHost({ NEXT_PUBLIC_PARTYKIT_HOST: "old.example.dev" })).toBe(
      "old.example.dev",
    );
    expect(roomServerHost({})).toBe("localhost:1999");
  });
});

describe("room server preconnect", () => {
  it("warms up a secure connection to a deployed room server", () => {
    expect(roomServerPreconnect("rooms.example.dev")).toBe("https://rooms.example.dev");
  });

  it.each(["localhost:1999", "127.0.0.1:1999"])("skips the local room server at %s", (host) => {
    expect(roomServerPreconnect(host)).toBeNull();
  });
});
