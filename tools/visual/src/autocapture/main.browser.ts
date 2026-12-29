// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// `bun run capture` from start to end, as its own process, on a stand-in Builder.
import { afterEach, describe, expect, it, setDefaultTimeout } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../paths";

setDefaultTimeout(60_000);

const REMOTE_FILE =
  "extra/file/remote-file.unverified: Slack's server gives Block Kit Builder no answer about a file block whose external_id isn't a real remote file's";

const made: string[] = [];
afterEach(async () => {
  for (const path of made.splice(0)) await rm(path, { recursive: true, force: true });
});

/** Runs the command and reads the files it says it wrote, which it then removes. */
async function capture(...prefixes: string[]) {
  const dir = await mkdtemp(join(tmpdir(), "capture-"));
  made.push(dir);
  const run = Bun.spawn(
    [
      "bun",
      `--preload=${join(import.meta.dir, "standInBuilder.ts")}`,
      join(import.meta.dir, "main.ts"),
      ...prefixes,
      "--markup-only",
      `--profile=${join(dir, "chromium")}`,
    ],
    { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(run.stdout).text(),
    new Response(run.stderr).text(),
    run.exited,
  ]);
  const files = [
    ...(stdout + stderr).matchAll(/\S+\/test-results\/capture\/[\w.-]+\.(?:json|txt|md)/g),
  ];
  made.push(...files.map(([file]) => file));
  const written = async (kind: RegExp) => {
    const file = files.find(([path]) => kind.test(path))?.[0];
    return file ? Bun.file(file).text() : undefined;
  };
  return {
    stdout,
    stderr,
    exitCode,
    gaveUp: await written(/\/gave-up-/),
    drift: await written(/\/drift-/),
  };
}

describe("bun run capture", () => {
  it("names in the drift report the fixtures the Builder can't show and the snapshots nobody asked for", async () => {
    const { drift, exitCode } = await capture("message/approval", "extra/file/remote-file");
    expect(drift).toContain(
      [
        "## Left out: name one in full to capture it (2)",
        "",
        "- `demo/probe@card+dark`: captured with a probe's other snapshots, no committed reference",
        `- \`${REMOTE_FILE.replace(":", "`:")}`,
        "",
      ].join("\n"),
    );
    expect(exitCode).toBe(0);
  });

  it("names them and exits 0 when the Builder can show nothing under the prefix", async () => {
    const { stdout, stderr, gaveUp, exitCode } = await capture("extra/file/remote-file");
    const list = `left out 1 items Block Kit Builder can't show:\n  ${REMOTE_FILE}\n`;
    expect(stdout).toContain(list);
    expect(gaveUp).toBe(list);
    expect(stderr).not.toContain("nothing to capture");
    expect(exitCode).toBe(0);
  });

  it("exits 1 when nothing has the prefix", async () => {
    const { stderr, gaveUp, exitCode } = await capture("message/no-such-fixture");
    expect(stderr).toContain("nothing to capture under message/no-such-fixture");
    expect(gaveUp).toBeUndefined();
    expect(exitCode).toBe(1);
  });
});
