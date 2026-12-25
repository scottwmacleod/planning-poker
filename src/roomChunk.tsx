import { lazy } from "react";
import type { ComponentProps } from "react";

import { RoomNotLoaded } from "./components/RoomNotLoaded";

type RoomPage = typeof import("./pages/Room").default;

let loaded: RoomPage | null = null;
let loading: Promise<{ default: RoomPage }> | null = null;

function loadRoom() {
  loading ??= import("./pages/Room").then(
    (m) => {
      loaded = m.default;
      return m;
    },
    (error) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

async function loadRoomOrNotice(): Promise<{ default: RoomPage | typeof RoomNotLoaded }> {
  try {
    return await loadRoom();
  } catch (error) {
    reportError(error);
    return { default: RoomNotLoaded };
  }
}

const LazyRoom = lazy(loadRoomOrNotice);

export function Room(props: ComponentProps<RoomPage>) {
  const Page = loaded ?? LazyRoom;
  return <Page {...props} />;
}

export function prefetchRoom() {
  return loadRoom().then(
    () => {},
    () => {},
  );
}
