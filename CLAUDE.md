# planning-poker

- Work on a branch and open a PR with the template filled in. Done means `bun run check` passes. The PR merges itself once `ci` passes, and merging to `main` deploys to production.
- Checks, tests and `git push` print only what failed, so run each one on its own and read the whole result. Piping it through `tail` or `grep` hides whether it passed. Run the tests with `bun run test`, adding a path for one file. A bare `bun test` can run on the wrong Bun.
- Lint is strict, and older files break rules that new code can't, so don't copy their habits. In a new test, start each async test with `expect.assertions(n)`, use `toStrictEqual`, give each regex the `u` flag, type each mock (`vi.fn<() => void>()`), and put a helper that uses nothing local at the top of the file, not inside `describe`. After your first draft, run `bun run lint` once: it fixes formatting itself and lists only what you added. Fix all of it in one go.
- The `hold` label stops a PR merging. PRs that change what may merge get it automatically, and only Scott removes it.
- The automatic checks stand in for Scott reading code. Never get one green by skipping a test, adding a retry, widening a timeout, adding a lint suppression or weakening an accessibility or speed check.

## Ask Scott first

- A new dependency, or anything that costs money or needs an account or secret.
- A change to the product's look.
- A change to `wrangler.jsonc` or `.github/workflows/`.
- Anything that can't be undone after merge.
