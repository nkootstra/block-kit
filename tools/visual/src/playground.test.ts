import { afterEach, describe, expect, it } from "bun:test";
import { join } from "node:path";
import { ROOT } from "./paths";
import { checkPlayground } from "./playground";

const ours = `/@fs${join(ROOT, "apps/playground/index.html")}`;
let server: ReturnType<typeof Bun.serve> | undefined;
afterEach(() => server?.stop(true));

/** A dev server that serves `allowed` paths under /@fs and refuses the rest, as Vite does. */
function serve(allowed: (path: string) => boolean) {
  server = Bun.serve({
    port: 0,
    fetch: (req) => {
      const path = decodeURIComponent(new URL(req.url).pathname);
      return path.startsWith("/@fs/") && !allowed(path)
        ? new Response("forbidden", { status: 403 })
        : new Response("<title>Block Kit Playground</title>");
    },
  });
  return `http://localhost:${server.port}`;
}

describe("checkPlayground", () => {
  it("accepts the playground this checkout serves", async () => {
    expect(await checkPlayground(serve((path) => path === ours))).toBeUndefined();
  });

  it("refuses a playground another checkout serves on the port", async () => {
    const base = serve((path) => path.startsWith("/@fs/elsewhere/"));
    expect(await checkPlayground(base)).toBe(
      `the playground at ${base} doesn't serve this checkout (${ROOT}): start this one's, or pass another --base`,
    );
  });

  it("says to start it when nothing answers", async () => {
    const base = serve(() => true);
    server!.stop(true);
    server = undefined;
    expect(await checkPlayground(base)).toBe(
      `nothing answers at ${base}: start the playground (bun run --cwd apps/playground dev)`,
    );
  });
});
