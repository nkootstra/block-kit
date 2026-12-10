import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "tsdown";
import { describe, expect, it } from "vitest";
import { library as config } from "../tsdown.config";

type Banner = (ctx: { format: "es"; fileName: string }) => string | undefined;

/**
 * React Server Components (Next.js App Router) need `"use client"` at the top of a module that
 * uses hooks and context, or importing `<Message>` into a server component fails. The parser,
 * relay and Web API entries stay usable from server code, so only the component entry gets it.
 */
describe("build", () => {
  const banner = (fileName: string) =>
    (config as { banner: Banner }).banner({ format: "es", fileName });

  it('marks the component entry "use client"', () => {
    expect(banner("index.js")).toBe('"use client";');
  });

  it.each(["mrkdwn.js", "server.js", "transport.js", "web-api.js", "index.d.ts"])(
    "leaves %s usable from server code",
    (fileName) => {
      expect(banner(fileName)).toBeUndefined();
    },
  );

  // The testing entry reaches the components through the package's name, which the build leaves
  // external. A relative import of anything outside src/testing would put that module in a chunk
  // shared with the main entry, and change the bundle every app downloads.
  it.each(readdirSync("src/testing").filter((file) => !file.includes(".test.")))(
    "keeps src/testing/%s off the main entry's modules",
    (file) => {
      const source = readFileSync(`src/testing/${file}`, "utf8");
      // `from "…"`, a bare `import "…"` and `import("…")`.
      const specifiers = [...source.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map(
        (m) => m[1]!,
      );
      const relative = specifiers.filter((path) => path.startsWith("."));
      expect(relative.filter((path) => !path.startsWith("./"))).toEqual([]);
    },
  );

  it("builds the testing entry as one file that imports the components by the package's name", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "block-kit-testing-"));
    try {
      await build({
        ...(config as Parameters<typeof build>[0]),
        entry: { testing: "src/testing/index.ts" },
        outDir,
        dts: false,
        sourcemap: false,
        logLevel: "silent",
        onSuccess: undefined,
        // Only the options here: tsdown would otherwise also load tsdown.config.ts and its entries.
        config: false,
      });
      const files = readdirSync(outDir);
      expect(files).toEqual(["testing.js"]);
      const output = readFileSync(join(outDir, "testing.js"), "utf8");
      expect(output).not.toMatch(/from\s*["']\.\.?\//);
      expect(output).toMatch(/from\s*["']@nkootstra\/block-kit["']/);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  // The browser entries must not pull the Node Slack SDK into a page, or a bundler would ship it
  // (and invite a bot token in with it). Their sources may not import it, not even as a type.
  it.each([
    "src/transport.ts",
    "src/interactivity/transport.ts",
    ...readdirSync("src/web-api")
      .filter((file) => !file.includes(".test."))
      .map((file) => `src/web-api/${file}`),
  ])("keeps @slack/web-api out of %s", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/(from|import)\s*\(?\s*["']@slack\/web-api/);
  });
});
