# Git hooks run on Bun, without hk

Rollin tried this first (rollin ADR-0031, 19 Dec 2026). On 20 Dec Scott asked to use every Bun feature we can, so planning-poker follows.

- `vendor/base/tooling/hooks/pre-commit` runs `bun fmt --staged`, `bun lint --staged --fix`, Biome and the no-comments check on the staged files. `pre-push` runs `check`. `hk.pkl`, `sm.pkl`, the vendored `hk/Config.pkl` and `fallback.mjs` are gone.
- `--pass-on-unpruned-suppressions` lets a commit through when a lint suppression belongs to a file outside it. The full `bun run lint` still fails on a stale one.
- A machine without hk, every cloud session included, used to get a fallback that checked without fixing. Now every machine gets the same hook, and it fixes.
- 21 Dec 2026: pre-commit dropped `--fix` from `bun lint`. Bun applies every fixable finding in a staged file, including the ones `oxlint-suppressions.json` holds back, so a one-word change rewrote code nobody touched (found on rollin, which broke its typecheck). Formatting still fixes; lint only checks.
- 22 Dec 2026: the no-comments check is gone (ADR-0004), so pre-commit runs formatting, `bun lint` and Biome.
