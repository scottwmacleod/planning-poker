# planning-poker

- Work on a branch and open a PR with the template filled in. Done means `bun run check` passes. The PR merges itself once `ci` passes, and merging to `main` deploys to production.
- The `hold` label stops a PR merging. PRs that change what may merge get it automatically, and only Scott removes it.
- The automatic checks stand in for Scott reading code. Never get one green by skipping a test, adding a retry, widening a timeout, adding a lint suppression or weakening an accessibility or speed check.

## Ask Scott first

- A new dependency, or anything that costs money or needs an account or secret.
- A change to the product's look.
- A change to `wrangler.jsonc` or `.github/workflows/`.
- Anything that can't be undone after merge.
