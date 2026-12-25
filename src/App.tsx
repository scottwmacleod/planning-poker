import { Suspense, useEffect } from "react";

import { roomIdFrom, usePathname } from "./navigation";
import Home from "./pages/Home";
import { startReturnVisits } from "./returnVisits";
import { Room } from "./roomChunk";

export default function App() {
  const roomId = roomIdFrom(usePathname());
  useEffect(() => {
    startReturnVisits(import.meta.env.PROD);
  }, []);
  return (
    <Suspense fallback={null}>{roomId ? <Room key={roomId} id={roomId} /> : <Home />}</Suspense>
  );
}
