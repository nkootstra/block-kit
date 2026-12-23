import { afterEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, preview } from "vite";
import { ROOT } from "./paths";
import { checkPlayground } from "./playground";

// These start real Vite servers with the playground's own config, since what a server answers is
// Vite's and that config's doing.
const PLAYGROUND = join(ROOT, "apps/playground");

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
});

/** A directory with a page in it: another worktree's playground, or a build. */
async function pageDir(...path: string[]) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "playground-")));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  const page = join(dir, ...path);
  await mkdir(page, { recursive: true });
  await Bun.write(join(page, "index.html"), "<title>Block Kit Playground</title>");
  return page;
}

const common = { configFile: join(PLAYGROUND, "vite.config.ts"), logLevel: "silent" } as const;

/** `vite` in `root`, reading files in `allow`. */
async function dev(root: string, allow?: string[]) {
  const server = await createServer({
    ...common,
    root,
    cacheDir: await pageDir(),
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { port: 0, strictPort: false, ws: false, ...(allow && { fs: { allow } }) },
  });
  cleanups.push(() => server.close());
  await server.listen();
  return new URL(server.resolvedUrls!.local[0]!).origin;
}

/** `vite preview` in `root`, of the build in `outDir`. */
async function built(root: string, outDir: string) {
  const server = await preview({
    ...common,
    root,
    build: { outDir },
    preview: { port: 0, strictPort: false },
  });
  cleanups.push(() => server.close());
  return new URL(server.resolvedUrls!.local[0]!).origin;
}

const START = "start this checkout's (bun run --cwd apps/playground dev), or pass its --base";
const unknown = (base: string) =>
  `the playground at ${base} doesn't say which checkout it serves. A built one can't: it may be of older code or another checkout. Stop it and ${START}`;

describe("checkPlayground", () => {
  it("accepts this checkout's development server", async () => {
    expect(await checkPlayground(await dev(PLAYGROUND))).toBeUndefined();
  });

  it("refuses an old build of this checkout", async () => {
    const base = await built(PLAYGROUND, await pageDir());
    expect(await checkPlayground(base)).toBe(unknown(base));
  });

  it("refuses a build from another worktree", async () => {
    const other = await pageDir("apps/playground");
    const base = await built(other, await pageDir());
    expect(await checkPlayground(base)).toBe(unknown(base));
  });

  it("refuses another worktree's development server", async () => {
    const other = await pageDir("apps/playground");
    const base = await dev(other);
    expect(await checkPlayground(base)).toBe(
      `the playground at ${base} serves another checkout (${other}): ${START}`,
    );
  });

  // A worktree can sit inside the checkout it belongs to, whose server may then read its files too.
  it("refuses a development server of a checkout around this one", async () => {
    const other = await pageDir("apps/playground");
    const base = await dev(other, [other, ROOT]);
    expect(await checkPlayground(base)).toBe(
      `the playground at ${base} serves another checkout (${other}): ${START}`,
    );
  });

  it("says to start it when nothing answers", async () => {
    const server = Bun.serve({ port: 0, fetch: () => new Response() });
    const base = `http://localhost:${server.port}`;
    await server.stop(true);
    expect(await checkPlayground(base)).toBe(
      `nothing answers at ${base}: start the playground (bun run --cwd apps/playground dev)`,
    );
  });
});
