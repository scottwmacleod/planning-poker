import { ROOM_PATH } from "./navigation";

export const ROOM_CHUNKS_META = "room-chunks";

export const ROOM_PRELOAD_SCRIPT = `if(${ROOM_PATH}.test(location.pathname))for(const h of document.querySelector('meta[name="${ROOM_CHUNKS_META}"]').content.split(",")){const l=document.createElement("link");l.rel="modulepreload";l.href=h;document.head.append(l)}`;
