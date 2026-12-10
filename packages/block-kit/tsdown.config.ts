import { writeFile } from "node:fs/promises";
import { defineConfig } from "tsdown";
import { collectCss, minifyCss } from "./build/css.ts";

/**
 * Inlines the `@import`s into one minified stylesheet. No source map: the package ships without
 * them (see `sourcemap` below).
 */
async function bundleCss(entry: string, out: string): Promise<void> {
  const { code } = minifyCss(await collectCss(entry), "dist");
  await writeFile(out, `${code}\n`);
}

export default defineConfig({
  entry: {
    index: "src/index.ts",
    mrkdwn: "src/parser/index.ts",
    transport: "src/transport.ts",
    server: "src/interactivity/index.ts",
    "web-api": "src/web-api/index.ts",
    testing: "src/testing/index.ts",
  },
  // The testing entry imports the components by the package's own name, so a test renders the
  // ones the app imports, and the main entry shares no chunk with it and stays one file.
  external: [/^@nkootstra\/block-kit$/],
  format: "esm",
  platform: "neutral",
  dts: true,
  // No source maps in the package: they were about 60% of the tarball, mostly a copy of src/,
  // and dist/index.js is unminified, with its comments and source file markers, so it reads well
  // in a debugger without them.
  sourcemap: false,
  clean: true,
  // Components use hooks and context, so React Server Components need them marked as client
  // code. The parser, relay and Web API entries stay importable from server code.
  banner: ({ fileName }) => (fileName === "index.js" ? '"use client";' : undefined),
  async onSuccess() {
    await bundleCss("src/styles.css", "dist/styles.css");
  },
});
