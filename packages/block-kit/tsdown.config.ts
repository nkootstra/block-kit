import { writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { defineConfig, type UserConfig } from "tsdown";
import { collectCss, minifyCss } from "./build/css.ts";

/**
 * Inlines the `@import`s into one minified stylesheet. No source map: the package ships without
 * them (see `sourcemap` below).
 */
async function bundleCss(entry: string, out: string): Promise<void> {
  const { code } = minifyCss(await collectCss(entry), "dist");
  await writeFile(out, `${code}\n`);
}

/** The package's entry points, as `exports` lists them. */
export const library = {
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
} satisfies UserConfig;

/**
 * The `block-kit` command (`bin`). Node only; it serves dev-page.js and the library's files from
 * dist/, and React and the markdown packages from their installs.
 */
const cli: UserConfig = {
  entry: { cli: "src/dev/cli.ts" },
  format: "esm",
  platform: "node",
  fixedExtension: false,
  dts: false,
  minify: true,
  clean: false,
  banner: "#!/usr/bin/env node",
};

/** Library sources the page imports, and the bare specifier it loads them by instead. */
const LIBRARY_ENTRIES: Record<string, string> = {
  "src/index.ts": "@nkootstra/block-kit",
  "src/interactivity/transport.ts": "@nkootstra/block-kit/transport",
};

/**
 * The page's own code. The components come from dist/index.js and React from the installed react
 * and react-dom, through the page's import map, so neither is bundled into it.
 */
const devPage: UserConfig = {
  format: "esm",
  platform: "browser",
  dts: false,
  clean: false,
  minify: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  entry: { "dev-page": "src/dev/ui/main.tsx" },
  deps: { neverBundle: [/^react(-dom)?(\/|$)/] },
  plugins: [
    {
      name: "block-kit-dev-externals",
      resolveId(source, importer) {
        if (!importer || !source.startsWith(".")) return null;
        const path = relative(process.cwd(), resolve(dirname(importer), source));
        const entry = LIBRARY_ENTRIES[`${path.replace(/\.tsx?$/, "")}.ts`];
        return entry ? { id: entry, external: true } : null;
      },
    },
  ],
};

export default defineConfig([library, cli, devPage]);
