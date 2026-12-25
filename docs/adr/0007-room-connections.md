# Room connections

How browsers reach a room and stay in it. Moved here from code comments on 21 Nov 2026.

## Room server (`room-server/server.ts`)

- **Origin allowlist.** The worker refuses any request whose `Origin` isn't the production site, the Vercel preview and branch deployments (`planning-poker-<anything>-scottwmacleods-projects.vercel.app`) or localhost. Browsers always send `Origin`, so this stops other websites using the server. It doesn't stop scripts, which can send any `Origin` they like; it isn't meant to.
- **Messages are validated.** Anything the protocol in `lib/types.ts` doesn't allow is dropped. Names are trimmed and capped at 24 characters, and an empty name is rejected.
- **The server speaks both "spectator" and "observer" for now** (`room-server/observerWords.ts`, #64). The app and the room server go live separately, so it accepts either word and sends both. The app now says "observer"; the old word goes once older tabs have closed. The app also still reads the old `poker-spectator` setting when `poker-observer` isn't set.
- **The entry module exports only the fetch handler and Durable Object classes.** workerd refuses to start otherwise, so `wrangler dev` and deploys fail. Shared constants, such as `ROOM_FULL_CODE`, live in `lib/types.ts`. A test in `server.test.ts` guards this.
- **A quiet room sleeps** (since 24 December 2026; ADR-0001 says why). After about 10 seconds without a message, Cloudflare drops the room from memory and keeps the sockets open. The next message, join or leave starts it again, and `onStart` rebuilds the room from the open connections.
- **Each connection carries what a rebuild needs** (`room-server/savedRoom.ts`): the phase, the deck, the round name, whether a new round can be undone, and its own participant, position and last vote. Any one connection can restore the room, including one that hasn't joined yet. Cloudflare caps this at 16,384 bytes for each connection. Saving only your own last vote, not all of `lastRound`, keeps the largest under 1 KB with 256-character ids and an 80-character round name (778 bytes, measured 25 Dec 2026). It stays on the server, and `viewFor` still decides what each browser sees.
- **Someone leaving can be what wakes the room.** Their connection is already missing from the open ones, so `onClose` puts them back from their own saved copy and then removes them. Without that they'd stay on screen and auto-reveal might not fire.
- **A connection whose saved copy can't be read or written is closed.** The browser reconnects and rejoins. If a deploy changes the saved shape, everyone connected at the time rejoins and unrevealed votes are lost.
- **An old socket closing doesn't remove someone who has already reconnected** under the same id. Connecting also closes any earlier socket with that id. After a dropped network the old one can look open for a while, and it would otherwise keep the person on screen after they leave, or count them twice in a full room.
- **An empty room is forgotten after about 10 seconds**, sooner than before, so a deck choice doesn't outlast a longer gap with nobody connected.
- **Local dev runs on port 1999**, which is what the client falls back to when no host is set.

## Client (`src/useRoomConnection.ts` for the socket, `src/pages/Room.tsx` for the page)

- **A full room stops the retries.** The server closes with `ROOM_FULL_CODE` (4000) once a room has 50 connections. A full room would turn every reconnect away too, so the client closes the socket for good and shows the room-full state.
- **A reconnect rejoins with the latest values.** Every connection runs the same `open` handler. The handler reads the name and observer setting from a ref that tracks what was last sent to the server, so a reconnect doesn't rejoin with the values the page started with.
- **The first retry comes after 300 ms**, because PartySocket's default wait of 3 seconds left people on "Reconnecting…" long after a brief drop was over.
- **Coming back online or pressing "Try again" swaps the socket for a new one with the same id**, because PartySocket's `reconnect()` does nothing while it's waiting to retry, which can take 10 seconds. After a full room, coming back online does nothing.
- **Your own vote shows before the server answers** (`src/ownVote.ts`, since 25 December 2026). The room on screen is the server's last answer with your unanswered taps applied on top, using the same rules as the server (`applyMessage`), so the card, the count and your row change together. That includes "Everyone's voted" when yours is the last vote, but only the server flips the cards.
- **The server's answer always wins.** Answers arrive in the order you tapped, so each one settles the oldest tap and later taps stay on top, which stops a card flashing back. The server says nothing when it refuses a vote, so a tap that no longer makes sense in its latest room (cards flipped, card not in the deck, you're observing) is dropped.
- **An unanswered vote doesn't linger.** It's dropped as soon as the connection closes, or after 5 seconds without an answer. A tap while the connection is known to be down isn't shown, because rejoining clears your vote.
- **The stored name is read on the first render**, so a returning visitor's socket opens on mount and the name form never flashes up.
- **Editing your name hands focus back.** Saving with Enter or cancelling with Escape unmounts the input, so focus returns to the name button. A blur from clicking elsewhere leaves focus where the click put it.
- **Copying the link can fail.** `navigator.clipboard` is missing on non-HTTPS pages, and `writeText` rejects when the browser denies permission, so the button says "copy failed". A second click restarts the 2 s window instead of stacking timers.
- **Leaving is navigation.** There's no leave button. Going home unmounts the room, which closes the socket, so others see the leave notice. Modified clicks on the home link keep the browser's open-in-new-tab behaviour.
- **The room server host** is read when connecting, not at import, so tests can stub it per case. Its `NEXT_PUBLIC_` name is a Next.js leftover: see #65 and #135.
