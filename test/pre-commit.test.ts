import { afterEach, beforeEach, describe, expect, it } from "vitest";

const root = `${import.meta.dir}/..`;
const room = "src/pages/Room.tsx";

async function run(cwd: string, command: string, ...args: string[]): Promise<string> {
  const child = Bun.spawn([command, ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true,
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`${command} ${args.join(" ")} failed:\n${stdout}${stderr}`);
  return stdout;
}

describe("pre-commit hook", () => {
  const state = { tree: "" };

  beforeEach(async () => {
    const tree = `${root}/node_modules/.cache/pre-commit-${crypto.randomUUID()}`;
    await run(root, "git", "worktree", "add", "--detach", tree, "HEAD");
    state.tree = tree;
    await run(state.tree, "bun", "install", "--frozen-lockfile", "--ignore-scripts");
  });

  afterEach(async () => {
    if (state.tree === "") return;
    await run(root, "git", "worktree", "remove", "--force", state.tree);
    state.tree = "";
  });

  it("leaves suppressed lint findings alone in a file it commits", async () => {
    expect.hasAssertions();
    const file = Bun.file(`${state.tree}/${room}`);
    const original = await file.text();
    const edited = original.replace("Room link copied to clipboard", "Room link copied");
    expect(edited).not.toBe(original);
    const suppressions = await Bun.file(`${root}/oxlint-suppressions.json`).text();
    expect(suppressions).toContain(`"${room}"`);
    await Bun.write(file, edited);
    await run(state.tree, "git", "add", room);

    await run(state.tree, `${root}/vendor/base/tooling/hooks/pre-commit`);

    await expect(run(state.tree, "git", "show", `:${room}`)).resolves.toBe(edited);
  }, 60_000);
});
