@docs/agents/sm-conventions.md

# planning-poker

Real-time planning poker for agile teams. A React and Vite frontend on Vercel (`src/`, two routes on the History API), plus a PartyServer room server on Cloudflare Workers (`room-server/`, configured in `wrangler.jsonc`). `lib/types.ts` holds the messages both sides share, and `lib/room.ts` holds the Room rules (join, vote, reveal, auto-reveal, new round, deck change) that the room server runs and the browser reads. Domain terms are in `CONTEXT.md`.

The rules every sm_ repo shares are in [`docs/agents/sm-conventions.md`](docs/agents/sm-conventions.md): definition of done, workflow, what to ask Scott first, the base copy, CI, tests, writing and agent skills. This file adds what only applies to planning-poker, and wins where the two differ.

## Definition of done

`bun run check` passes: typecheck, `bun lint`, Biome (CSS), `bun fmt`, `bun test` and the build. It takes about 15 seconds locally and pre-push runs it too, so it's the one command to check your own PR. CI runs the same gates in the required `ci` check, plus a dry run of the room server bundle (`bun --bun x wrangler deploy --dry-run`).

`bunfig.toml` gives jsdom to every test file without `@vitest-environment node`, registers the jest-dom matchers, and restores mocks, stubbed globals and environment variables before each test. Test files import from `vitest`, which Bun builds in. `test/vitest.d.ts` types `vi.mock` as returning nothing: Bun's types say it may return a promise, and wrapping the call in `void` stops Bun hoisting it.

Typecheck covers the app and `room-server`.

## Rules

- Merging to `main` deploys the room server (`deploy-worker` in `ci.yml`). The deploy job runs in the `production` GitHub environment, which only `main` can use and which holds `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, so a workflow on any other branch can't read them. Auto-merge merges with the `SM_MERGE_TOKEN` secret, because a merge made with `GITHUB_TOKEN` starts no workflows; the daily run on `main` deploys too, which covers Dependabot merges.
- Ask Scott before changing `wrangler.jsonc` or `.github/workflows/`, as well as the shared list in `sm-conventions.md`: they decide what deploys and what may merge. PRs that touch them get `hold` automatically.
- `bun lint` also loads `@shadcn/lint` for Tailwind classes: unknown classes, raw palette colours and arbitrary values fail. When no scale step fits, name the value as a `--poker-*` token in `src/index.css` and use it as an arbitrary variable, like `text-(length:--poker-text-card)`; don't allow-list it.
- One scale (`test/scale.test.ts`): margins, padding, gaps and offsets use only the `space-1` to `space-8` tokens; text is `text-xs`, `text-sm`, `text-base`, `text-2xl` or `text-4xl` (12, 14, 16, 24, 36px); the theme has five colours (`ground`, `ink`, `ink-muted`, `line`, `signal-ink`), with tints as opacity steps such as `bg-signal-ink/10`.
- Space Grotesk and JetBrains Mono come as a small core file (ASCII and typographic punctuation, preloaded) and the full file behind `unicode-range` for anything else a user types. `test/fonts.test.ts` checks the split and the core file's coverage.
- `room-server/server.ts` is the worker's entry module: it may export only the fetch handler and Durable Object classes. Shared constants go in `lib/types.ts`.
- A PR body fills in the PR template, including the browser test checklist below the product marker.

## Claude Code

- Run `/simplify` before pushing.

## Agent skills

### Issue tracker

GitHub Issues for `scottwmacleod/planning-poker`, via `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` plus `docs/adr/` at the root. See `docs/agents/domain.md`.

### shadcn MCP

`.mcp.json` runs the shadcn MCP (pinned in its args), so Claude can search the shadcn registry and read its components and examples as a reference. The UI is shadcn/ui on its UI SDK base (ADR-0015): `components.json` records the `ui-sdk-nova` style, and `src/components/ui/` holds the components, with `cva` variants on the `--sm-*` tokens. A new component comes from shadcn's ui-sdk base (`shadcn add`, or in a cloud session, where `ui.shadcn.com` is blocked, copied from `apps/v4/registry/bases/ui-sdk/ui/` in `shadcn-ui/ui`), restyled with the product's own tokens. Never run the MCP's init command. Searches need the registry named, as in `registries: ["@shadcn"]`. Bump the pin by hand when a newer shadcn is wanted.

### Implement loop

Repo rules for `/implement`: queue, branch, PR and merge mechanics, limits, and human-stop triggers. See `docs/agents/implement.md`.

### Browser checks

The setup is in `docs/agents/ui-browser-checks.md`. `bun run build && bun run preview` serves the built app on port 4173. Run `bun run dev:room-server` beside it so rooms connect.
