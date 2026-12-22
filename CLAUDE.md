# planning-poker

Real-time planning poker for agile teams. A React and Vite app on Vercel (`src/`) talks to a PartyServer room server on Cloudflare Workers (`room-server/`). Both sides share the messages in `lib/types.ts` and the Room rules in `lib/room.ts`. Domain terms are in `CONTEXT.md`, and past decisions are in `docs/adr/`.

Scott owns this and doesn't read code. Make technical decisions yourself and explain outcomes in plain English; Scott decides product questions.

## Working here

- Done means `bun run check` passes. Use Bun, not npm or npx.
- Work on a branch and open a PR with the template filled in. It merges itself once `ci` passes, and merging to `main` deploys the room server to production.
- The `hold` label stops a PR merging. PRs that change what may merge get it automatically, and only Scott removes it.
- The automatic checks stand in for Scott reading code. Never get one green by skipping a test, adding a retry, widening a timeout, adding a lint suppression or weakening an accessibility or speed check.
- Australian English in docs, PRs and UI copy.

## Ask Scott first

- A new dependency, or anything that costs money or needs an account or secret.
- A change to the product's look.
- A change to `wrangler.jsonc` or `.github/workflows/`.
- Anything that can't be undone after merge.

## Traps

- `room-server/server.ts` may export only the fetch handler and Durable Object classes. Shared constants go in `lib/types.ts`.
- `bun lint --fix` also rewrites old findings held in `oxlint-suppressions.json`, so check its diff.
- When no spacing, type or colour step fits, add a `--poker-*` token in `src/index.css` rather than an arbitrary value.
- To test in a browser, run `bun run build && bun run preview` with `bun run dev:room-server` beside it, or rooms won't connect.
