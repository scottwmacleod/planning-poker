interface BuiltSite {
  text: (name: string) => string;
  scripts: string[];
  respond: (path: string) => Response;
}

interface BuiltFile {
  type: string;
  body: ArrayBuffer;
}

async function readFolder(folder: string): Promise<Map<string, BuiltFile>> {
  const names = await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: folder }));
  const files = new Map<string, BuiltFile>();
  await Promise.all(
    names.map(async (name) => {
      const file = Bun.file(`${folder}/${name}`);
      files.set(`/${name}`, { type: file.type, body: await file.arrayBuffer() });
    }),
  );
  return files;
}

export async function buildSite(): Promise<BuiltSite> {
  const made = await Bun.$`mktemp -d`.text();
  const folder = made.trim();
  const root = `${import.meta.dir}/../..`;
  await Bun.$`bun --bun x vite build --outDir ${folder} --emptyOutDir`.cwd(root).quiet();
  const files = await readFolder(folder);
  await Bun.$`rm -rf ${folder}`;
  return {
    text: (name) => new TextDecoder().decode(files.get(name)?.body),
    scripts: [...files.keys()].filter((name) => /^\/assets\/.*\.(?:js|css)$/u.test(name)),
    respond(path) {
      const file = files.get(path) ?? files.get("/index.html");
      return new Response(file?.body, { headers: { "content-type": file?.type ?? "" } });
    },
  };
}
