# Return visits open from a saved copy

Until 25 December 2026, every visit waited about three round trips for `index.html`, although the browser already had everything it names. Now a small service worker keeps the page and its files together, so a return visit paints without waiting for the network. The worker is `src/returnVisitWorker.ts`, the page's half is `src/returnVisits.ts`, and the `returnVisits` plugin in `vite.config.ts` writes `sw.js`.

Measured in Chromium on a new connection with the worker asleep, first paint on the home page went from 1,280 to 68 ms at a 400 ms round trip, 372 to 72 ms at 100 ms, and 204 to 76 ms at 40 ms. With the processor slowed 6 times, a fast connection paints sooner but isn't ready any sooner, because running the scripts takes most of the time.

## What it answers

- **Only the home page, room pages and `/assets/`.** Analytics, `/_vercel/`, sockets, other sites, anything but a `GET` and requests for part of a file go to the network as before.
- **Reloading always asks the network.** If the page looks wrong or old, a reload fixes it, as it always has. It reads `request.cache`, because Safari and Firefox don't have `isReloadNavigation`. We've only seen that work in Chromium. A browser that doesn't say it's reloading gets the saved copy, and a second reload gets the new one.
- **One copy of the page serves every room**, saved as `/`, so no room id reaches the cache (ADR-0005). The page's headers are saved with it, so the security policy and the rule about who may embed it still apply.
- **If the saved copy can't be read**, the request goes to the network.

## How a version is saved

- **All of it or none of it.** The worker fetches the page and every script, stylesheet and core font before it saves any of them. It gives up if one is missing, if a script comes back as a page (Vercel answers a missing file with `index.html`), or if the page names a file from another build. A file the browser remembers wrongly is fetched again past its cache.
- **The old page goes once every file of the new version has arrived**, before any of them is saved. So if storage is full, visits ask the network, as they did before the worker. Until later on 25 December, a failed save kept the old page, and in our test with full storage every visit got the old version. That could have gone on for 15 days.
- **If a new file won't load, the old version stays**, and the next visit tries again. The network's page needs that same file, so it wouldn't open either.
- **Tabs don't mix versions.** File names carry a hash of their contents, and the version before stays saved for tabs that are still open.
- **The version is a hash of the page, the file names, the worker, how long a copy is kept and the headers in `vercel.json`.** A deploy that changes none of those downloads nothing.
- **It starts three seconds after the page has loaded**, with a timer, because Safari has no `requestIdleCallback`. It runs only on the live site, and not inside another page such as the portfolio, so local dev, `bun run preview` and Lighthouse never see it.

## If the saved copy doesn't work

Nobody should have to know that a reload fixes it. The worker deletes the saved page and opens the address again from the network when:

- **the page hasn't said it started within 10 seconds.** The app says so when it first draws (on a room link, once the room's code has loaded), which took under 0.3 seconds with the processor slowed 6 times and 2.3 seconds at worst with it slowed 20 times. This is in the worker so that it also works when none of our scripts can run, such as after a mistake in the security policy.
- **the browser finds a new version before the page has started.** Then it doesn't wait the 10 seconds, so a fix arrives by itself.
- **the page crashes and goes blank**, at any time. React removes everything on screen when that happens, so there's nothing left to interrupt. The page sends the address it's at, because the worker only knows the one it was first opened with. If the crashed page is an older version than the one saved, the worker opens the saved one and keeps it, but only the first time.

It can't loop. It only acts while there's a saved page, and that page is deleted after a crash of its own version or a second crash of any other. The second case matters because the network can answer instead of the saved page, such as after 15 days, with a version that also crashes. A tab in the background is left alone if it hasn't started, because the browser may be holding it back.

**"Try again" on "Can't reach this room" reloads if a newer version has arrived** since the page opened. Otherwise, or if the browser is offline, it reconnects in place. So an app that's too old for the room server gets out by itself.

This starts with the first version that has it. An older worker can't do it.

## How a deploy reaches people

A new version takes over in the background, with no prompt and no forced reload. A page that works never changes in front of you.

| Who                                                  | What they see after a deploy                                                            |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Visits daily or weekly                               | The version from their last visit, once. The next visit has the new one.                |
| Last visited 15 or more days ago                     | The new version straight away.                                                          |
| Has a tab open and comes back to it after the deploy | That tab stays as it is until it's reloaded, as before. Their next visit is up to date. |

The browser looks for a new `sw.js` on every visit. The page asks as well, on each visit and when its tab is shown again, at most once an hour. Fifteen days covers teams who plan every two weeks.

## What the room server has to keep supporting

**Any app version that was live in the last 15 days, plus as long as its tab stays open.** Before this, only the open tab counted. So a change to the protocol needs both sides to work for 15 days after the app stops using the old form:

- the `/parties/main/<id>` path on the same host, and the app's `Origin`
- the `key` in a connection's address, and apps that send none ([ADR-0007](0007-room-connections.md))
- every message and field in `ClientMessage`, including messages with no `round`
- every field in the room state the app reads (add the new name beside the old one)
- `pong` first on a new connection and after each `ping`, and close code 4000 for a full room

The `/_sm/` addresses in `vercel.json` need the same care.

## Turning it off

Change `RETURN_VISITS` in `src/returnVisits.ts` to `{ on: false }` and deploy. The checks pass either way. `sw.js` then deletes the saved copies and unregisters itself, and the page does the same. Each browser is clear after its next visit, and that one visit may still open the saved copy. **Don't delete `sw.js` instead:** browsers keep the worker they have when its file goes missing. If that did happen, they'd ask the network first after 15 days.

## Browsers

Our tests run the built worker against a stand-in browser, and the change was checked by hand in Chromium. Safari and Firefox haven't been tested. From their documentation on 25 December 2026:

- **Safari** deletes a site's saved data, workers included, after 7 days of using Safari without visiting that site, and drops unused workers after a few weeks. A weekly visitor there often just gets today's behaviour. ([Tracking prevention](https://webkit.org/tracking-prevention/), [workers](https://webkit.org/blog/8090/workers-at-your-service/))
- **Firefox** allows workers in private windows since version 139, and older versions load as they do now. ([Bug 1320796](https://bugzilla.mozilla.org/show_bug.cgi?id=1320796))
- **All of them** skip the HTTP cache when they check `sw.js`, so it needs no header of its own. ([MDN](https://developer.mozilla.org/docs/Web/API/ServiceWorkerRegistration/updateViaCache))

**Showing the page as soon as it's ready in Safari.** Safari's engine keeps a page blank until it holds over 200 characters or a graphic over 32 by 32 pixels, or until every script, style sheet and font has finished, analytics included (`checkAndDispatchDidReachVisuallyNonEmptyState` in WebKit's `LocalFrameView.cpp`). The loading screen and the join form are both shorter than that, so a slow analytics script hid them. So the body starts with an empty 40 by 40 graphic, which nobody sees and screen readers skip (2026-12-26). Our checks only run Chromium, which doesn't wait, so a test holds the graphic in place.

## Not done

- **Waiting briefly for the network before using the saved copy.** We built a 100 ms wait. It caught a new version only at round trips of 10 and 20 ms, not at 40 or 100, and every visit then painted in about 200 ms instead of 80.
- **Reloading the home page when a new version arrives** would make it flash under someone about to press "Create room". Reloading rooms isn't possible either: it would drop your card and show teammates that you left.
- **Loading the new version when someone presses "Create room"** would make them wait for the server (about 1.3 seconds at a 400 ms round trip), when a new room now shows at once.
- **rollin's "Reload to update" button** (its ADR-0019) suits an app people keep open. Here it would appear in the middle of a round.
