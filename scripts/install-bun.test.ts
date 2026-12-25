// The action that installs Bun in the Playwright container (.github/actions/install-bun), against a
// server that stands in for GitHub's releases.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { packageManager } from "../package.json";

const ROOT = join(import.meta.dir, "..");
const RELEASE = `/bun-v${packageManager.slice("bun@".length)}`;

describe("install-bun", () => {
  let dir = "";
  let zip: Uint8Array<ArrayBuffer>;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "install-bun-"));
    await Bun.write(join(dir, "bun-linux-x64/bun"), "#!/bin/sh\necho the released bun\n");
    await $`zip -qr bun.zip bun-linux-x64`.cwd(dir);
    zip = await Bun.file(join(dir, "bun.zip")).bytes();
    await mkdir(join(dir, "bin"));
  });
  afterEach(() => rm(dir, { recursive: true }));

  /** Runs the action's script against a release that lists `sum` and refuses each file at first. */
  async function install(sum: string) {
    const asked: string[] = [];
    using server = Bun.serve({
      port: 0,
      fetch(request) {
        const { pathname } = new URL(request.url);
        const first = !asked.includes(pathname);
        asked.push(pathname);
        if (first) return new Response("refused", { status: 403 });
        if (pathname === `${RELEASE}/bun-linux-x64.zip`) return new Response(zip);
        if (pathname === `${RELEASE}/SHASUMS256.txt`)
          return new Response(`${sum}  bun-linux-x64.zip\n`);
        return new Response("not found", { status: 404 });
      },
    });
    const script = join(ROOT, ".github/actions/install-bun/install.sh");
    const run = await $`bash ${script} ${server.url.origin} ${join(dir, "bin")}`
      .cwd(ROOT)
      .quiet()
      .nothrow();
    return { asked, exitCode: run.exitCode, stdout: run.stdout.toString() };
  }

  it("asks again for a file that is refused the first time", async () => {
    const { asked, exitCode, stdout } = await install(
      new Bun.CryptoHasher("sha256").update(zip).digest("hex"),
    );
    expect(asked).toEqual([
      `${RELEASE}/bun-linux-x64.zip`,
      `${RELEASE}/bun-linux-x64.zip`,
      `${RELEASE}/SHASUMS256.txt`,
      `${RELEASE}/SHASUMS256.txt`,
    ]);
    expect(stdout).toEndWith("the released bun\n");
    expect(exitCode).toBe(0);
  }, 30_000);

  it("installs nothing whose checksum isn't the release's", async () => {
    const { exitCode } = await install("0".repeat(64));
    expect(exitCode).not.toBe(0);
    expect(await Bun.file(join(dir, "bin/bun")).exists()).toBe(false);
  }, 30_000);
});
