# CI, merging and room server deploys

The shared rules (one required check named `ci`, squash auto-merge, the `hold` label, Dependabot majors waiting for Scott) are in `CLAUDE.md`. This records what planning-poker adds on top, moved here from comments in `.github/workflows/` on 21 Nov 2026.

- **`ci` does work, then waits.** It builds, checks the bundle size and runs Lighthouse, then waits for `checks` (types, lint, tests and the room server dry-run bundle), which runs beside it. It fails if `checks` failed, was cancelled or didn't finish in eight minutes. Branch protection requires `ci` and nothing else. Until 25 Dec 2026 this was four jobs and a fifth that `needs`ed them, but each spent about 15 seconds waiting for a runner and setting up, some for a second of work. A docs-only PR skips every step.
- **Merging to `main` deploys the room server.** Auto-merge turns on with `SM_MERGE_TOKEN`, Scott's token, because a merge made with `GITHUB_TOKEN` starts no workflows on `main`, and the room server wouldn't deploy.
- **A daily run on `main` backs that up.** It deploys anything merged without the token (Dependabot merges), and seeds the `node_modules` cache and `main`'s bundle sizes, which PR runs compare against.
- **`audit` is not a required check.** A new advisory can turn it red on a PR that changed nothing related, and that shouldn't block the merge.
- **Permissions are the least each job needs.** The workflow reads pull requests because each job lists a PR's changed files to spot a docs-only PR. Only `ci` writes to pull requests, to keep one bundle-size comment per PR up to date.
- **22 Dec 2026:** Scott asked for the agent setup to be pared back. The weekly `behind` check and the no-comments check are gone, along with the installed skills and the `docs/agents/` guides.
