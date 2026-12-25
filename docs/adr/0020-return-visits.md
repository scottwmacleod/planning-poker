# Return visits open from a saved copy

Until 25 December 2026, every visit waited about three round trips for `index.html`, although the browser already had everything it names. Now a small service worker keeps the page and its files together, so a return visit paints without waiting for the network. The worker is `src/returnVisitWorker.ts`, the page's half is `src/returnVisits.ts`, and the `returnVisits` plugin in `vite.config.ts` writes `sw.js`.

Measured in Chromium on a new connection with the worker asleep, first paint on the home page went from 1,280 to 68 ms at a 400 ms round trip, 372 to 72 ms at 100 ms, and 204 to 76 ms at 40 ms. With the processor slowed 6 times, a fast connection paints sooner but isn't ready any sooner, because running the scripts takes most of the time.

## What it answers

- **Only the home page, room pages and `/assets/`.** Analytics, `/_vercel/`, sockets, other sites, anything but a `GET` and requests for part of a file go to the network as before.
- **Reloading always asks the network.** If the page looks wrong or old, a reload fixes it, as it always has. "Try again" on "Can't reach this room" reloads too. It reads `request.cache`, because Safari and Firefox don't have `isReloadNavigation`. We've only seen that work in Chromium. A browser that doesn't say it's reloading gets the saved copy, and a second reload gets the new one.
- **One copy of the page serves every room**, saved as `/`, so no room id reaches the cache (ADR-0005). The page's headers are saved with it, so the security policy and the rule about who may embed it still apply.
- **If the saved copy can't be read**, the request goes to the network.

## How a version is saved

- **All of it or none of it.** The worker fetches the page and every script, stylesheet and core font before it saves any of them. It gives up if one is missing, if a script comes back as a page (Vercel answers a missing file with `index.html`), or if the page names a file from another build. A file the browser remembers wrongly is fetched again past its cache.
- **Tabs don't mix versions.** File names carry a hash of their contents, and the version before stays saved for tabs that are still open.
- **The version is a hash of the page, the file names, the worker, how long a copy is kept and the headers in `vercel.json`.** A deploy that changes none of those downloads nothing.
- **It starts three seconds after the page has loaded**, with a timer, because Safari has no `requestIdleCallback`. It runs only on the live site, and not inside another page such as the portfolio, so local dev, `bun run preview` and Lighthouse never see it.

## How a deploy reaches people

A new version takes over in the background, with no prompt and no forced reload. The page in front of you never changes.

| Who                                                  | What they see after a deploy                                                            |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Visits daily or weekly                               | The version from their last visit, once. The next visit has the new one.                |
| Last visited 15 or more days ago                     | The new version straight away.                                                          |
| Has a tab open and comes back to it after the deploy | That tab stays as it is until it's reloaded, as before. Their next visit is up to date. |

The browser looks for a new `sw.js` on every visit. The page asks as well, on each visit and when its tab is shown again, at most once an hour. Fifteen days covers teams who plan every two weeks.

## What the room server has to keep supporting

**Any app version that was live in the last 15 days, plus as long as its tab stays open.** Before this, only the open tab counted. So a change to the protocol needs both sides to work for 15 days after the app stops using the old form:

- the `/parties/main/<id>` path on the same host, and the app's `Origin`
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

## Not done

- **Waiting briefly for the network before using the saved copy** would show a new version sooner, but on a slow link it gives up the gain.
- **Reloading the home page when a new version arrives** would make it flash under someone about to press "Create room".
- **rollin's "Reload to update" button** (its ADR-0019) suits an app people keep open. Here it would appear in the middle of a round.
