// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const root = `${import.meta.dir}/..`;
const nothing = "0".repeat(40);

const cleanEnv = [
  "env",
  "-u",
  "CI",
  "-u",
  "GIT_DIR",
  "-u",
  "GIT_WORK_TREE",
  "-u",
  "GIT_INDEX_FILE",
  "-u",
  "SM_PUSHING",
];

async function run(cwd: string, command: string[], stdin = "") {
  const child = Bun.spawn([...cleanEnv, ...command], {
    cwd,
    stdin: new Blob([stdin]),
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true,
  });
  const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  return { stdout: stdout.trim(), code };
}

describe("running the checks", () => {
  const state = { repo: "" };
  const git = async (...args: string[]) => {
    const { stdout } = await run(state.repo, ["git", ...args]);
    return stdout;
  };
  const check = async () => {
    const { code } = await run(state.repo, ["bun", "run", "check"]);
    return code;
  };
  const push = async (commit = "HEAD") => {
    const sha = await git("rev-parse", commit);
    return run(
      state.repo,
      ["vendor/base/tooling/hooks/pre-push"],
      `refs/heads/x ${sha} refs/heads/x ${nothing}\n`,
    );
  };
  const timesChecked = async () => {
    const ran = await Bun.file(`${state.repo}/.git/ran`).text();
    return ran.length;
  };

  beforeEach(async () => {
    const { stdout } = await run(root, ["mktemp", "-d"]);
    state.repo = stdout;
    await run(root, ["cp", "-R", "vendor", state.repo]);
    const scripts = {
      check: "bun vendor/base/tooling/run.mjs check",
      lint: "bun vendor/base/tooling/run.mjs lint",
      "lint:all": "bun lint --no-script",
      "check:all":
        "bun --version && printf x >> .git/ran && test ! -f broken && test ! -f .git/broken",
    };
    const packageManager = `bun@${Bun.version}`;
    await Bun.write(`${state.repo}/package.json`, JSON.stringify({ packageManager, scripts }));
    await git("init", "-q");
    await git("config", "user.email", "test@example.com");
    await git("config", "user.name", "Test");
    await git("add", "--all");
    await git("commit", "-q", "--no-verify", "-m", "first");
  });

  afterEach(async () => {
    await run(root, ["rm", "-rf", state.repo]);
  });

  it("doesn't repeat them on push when the same files just passed", async () => {
    expect.hasAssertions();
    await expect(check()).resolves.toBe(0);
    await expect(push()).resolves.toMatchObject({ code: 0 });
    await expect(timesChecked()).resolves.toBe(1);
  });

  it("counts files checked just before they were committed", async () => {
    expect.hasAssertions();
    await Bun.write(`${state.repo}/new.txt`, "new");
    await expect(check()).resolves.toBe(0);
    await git("add", "--all");
    await git("commit", "-q", "--no-verify", "-m", "second");
    await expect(push()).resolves.toMatchObject({ code: 0 });
    await expect(timesChecked()).resolves.toBe(1);
  });

  it("repeats them when the pushed commit differs from what passed", async () => {
    expect.hasAssertions();
    await expect(check()).resolves.toBe(0);
    await Bun.write(`${state.repo}/new.txt`, "new");
    await git("add", "--all");
    await git("commit", "-q", "--no-verify", "-m", "second");
    await expect(push()).resolves.toMatchObject({ code: 0 });
    await expect(timesChecked()).resolves.toBe(2);
  });

  it("stops the push when the checks failed", async () => {
    expect.hasAssertions();
    await Bun.write(`${state.repo}/broken`, "");
    await git("add", "--all");
    await git("commit", "-q", "--no-verify", "-m", "broken");
    await expect(check()).resolves.not.toBe(0);
    await expect(push()).resolves.not.toMatchObject({ code: 0 });
    await expect(timesChecked()).resolves.toBe(2);
  });

  it("forgets a pass when the same files fail later", async () => {
    expect.hasAssertions();
    await expect(check()).resolves.toBe(0);
    await Bun.write(`${state.repo}/.git/broken`, "");
    await expect(check()).resolves.not.toBe(0);
    await Bun.file(`${state.repo}/.git/broken`).delete();
    await expect(push()).resolves.toMatchObject({ code: 0 });
    await expect(timesChecked()).resolves.toBe(3);
  });

  const usePinnedBun = async (body: string) => {
    const folder = `${state.repo}/home/.cache/sm-bun/99.0.0`;
    await run(state.repo, ["mkdir", "-p", folder]);
    await Bun.write(`${folder}/bun`, `#!/bin/sh\n${body}\n`);
    await run(state.repo, ["chmod", "+x", `${folder}/bun`]);
    const pkg = await Bun.file(`${state.repo}/package.json`).text();
    await Bun.write(`${state.repo}/package.json`, pkg.replace(`bun@${Bun.version}`, "bun@99.0.0"));
  };
  const withPinnedBun = async (...args: string[]) => {
    const result = await run(state.repo, ["env", `HOME=${state.repo}/home`, "bun", ...args]);
    return result;
  };

  it("runs on the pinned Bun when the installed one is older", async () => {
    expect.hasAssertions();
    await usePinnedBun(`printf x >> .git/pinned\nexec "${process.execPath}" "$@"`);
    await expect(withPinnedBun("run", "check")).resolves.toMatchObject({ code: 0 });
    await expect(Bun.file(`${state.repo}/.git/pinned`).exists()).resolves.toBe(true);
  });

  it("hands lint options to the linter of the pinned Bun", async () => {
    expect.hasAssertions();
    await usePinnedBun('echo "$@"');
    await expect(withPinnedBun("run", "lint", "--no-script", "--fix")).resolves.toStrictEqual({
      code: 0,
      stdout: "pass  bun lint --no-script --fix",
    });
  });

  it("lists only lint findings on changed lines when older ones share the rule", async () => {
    expect.assertions(3);
    await Bun.write(`${state.repo}/a.ts`, "old\n");
    await git("add", "--all");
    await git("commit", "-q", "--no-verify", "-m", "second");
    await Bun.write(`${state.repo}/a.ts`, "old\nnew\n");
    await usePinnedBun(
      'echo "a.ts:1:1: error x(y): old"; echo "a.ts:2:1: error x(y): new"; exit 1',
    );
    const { code, stdout } = await withPinnedBun("run", "lint");
    expect(code).toBe(1);
    expect(stdout).toContain("a.ts:2:1");
    expect(stdout).not.toContain("a.ts:1:1");
  });

  it("tidies files in a check but never while pushing", async () => {
    expect.assertions(4);
    const pkg = await Bun.file(`${state.repo}/package.json`).text();
    const tidies = '"scripts":{"format:all":"touch .git/tidied",';
    await Bun.write(`${state.repo}/package.json`, pkg.replace('"scripts":{', tidies));
    await expect(push()).resolves.toMatchObject({ code: 0 });
    await expect(Bun.file(`${state.repo}/.git/tidied`).exists()).resolves.toBe(false);
    await expect(check()).resolves.toBe(0);
    await expect(Bun.file(`${state.repo}/.git/tidied`).exists()).resolves.toBe(true);
  });

  it("keeps lint allowances when a file can't be formatted", async () => {
    expect.assertions(2);
    await Bun.write(`${state.repo}/oxlint-suppressions.json`, "{}");
    await run(state.repo, ["mkdir", "node_modules"]);
    await usePinnedBun('echo "$@" >> .git/calls');
    const pkg = await Bun.file(`${state.repo}/package.json`).text();
    const broken = '"scripts":{"format:all":"false",';
    await Bun.write(`${state.repo}/package.json`, pkg.replace('"scripts":{', broken));
    await expect(withPinnedBun("run", "lint")).resolves.toMatchObject({ code: 0 });
    await expect(Bun.file(`${state.repo}/.git/calls`).text()).resolves.not.toContain("prune");
  });

  it("keeps lint allowances until packages are installed", async () => {
    expect.assertions(4);
    await Bun.write(`${state.repo}/oxlint-suppressions.json`, "{}");
    await usePinnedBun('echo "$@" >> .git/calls');
    const calls = Bun.file(`${state.repo}/.git/calls`);
    await expect(withPinnedBun("run", "lint")).resolves.toMatchObject({ code: 0 });
    await expect(calls.text()).resolves.not.toContain("prune");
    await run(state.repo, ["mkdir", "node_modules"]);
    await expect(withPinnedBun("run", "lint")).resolves.toMatchObject({ code: 0 });
    await expect(calls.text()).resolves.toContain("prune");
  });

  it("refuses options it would otherwise drop", async () => {
    expect.hasAssertions();
    await expect(run(state.repo, ["bun", "run", "check", "--fix"])).resolves.toMatchObject({
      code: 1,
    });
  });
});
