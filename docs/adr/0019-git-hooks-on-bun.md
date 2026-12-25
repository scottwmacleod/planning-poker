# Git hooks run on Bun, without hk

Rollin tried this first (rollin ADR-0031, 19 Dec 2026). On 20 Dec Scott asked to use every Bun feature we can, so planning-poker follows.

- `vendor/base/tooling/hooks/pre-commit` runs `bun fmt --staged`, `bun lint --staged --fix`, Biome and the no-comments check on the staged files. `pre-push` runs `check`. `hk.pkl`, `sm.pkl`, the vendored `hk/Config.pkl` and `fallback.mjs` are gone.
- `--pass-on-unpruned-suppressions` lets a commit through when a lint suppression belongs to a file outside it. The full `bun run lint` still fails on a stale one.
- A machine without hk, every cloud session included, used to get a fallback that checked without fixing. Now every machine gets the same hook, and it fixes.
- 21 Dec 2026: pre-commit dropped `--fix` from `bun lint`. Bun applies every fixable finding in a staged file, including the ones `oxlint-suppressions.json` holds back, so a one-word change rewrote code nobody touched (found on rollin, which broke its typecheck). Formatting still fixes; lint only checks.
- 22 Dec 2026: the no-comments check is gone (ADR-0004), so pre-commit runs formatting, `bun lint` and Biome.
- 25 Dec 2026: `check`, `lint` and `typecheck` go through `vendor/base/tooling/run.mjs`, which does two things. It fetches the pinned Bun when the installed one is older: on Bun 1.4, `bun lint` and `bun check` run the package script of the same name, which called itself without end. It also remembers the exact files that passed `check`, so pushing those files again skips the repeat. Any difference in the files runs everything, and CI always does.
- 25 Dec 2026, later: `test` and `format` go through `run.mjs` too. Run locally, `check` and `lint` first format the files and drop lint allowances nothing uses, then list only the findings on changed lines. The push hook doesn't tidy, because the commit being pushed wouldn't have the fix. CI never tidies, and reports every finding.
