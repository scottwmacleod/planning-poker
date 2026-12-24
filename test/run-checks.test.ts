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
    await run(root, ["cp", "-R", "--parents", "vendor/base/tooling", state.repo]);
    const scripts = {
      check: "bun vendor/base/tooling/run.mjs check",
      "check:all": "printf x >> .git/ran && test ! -f broken",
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
});
