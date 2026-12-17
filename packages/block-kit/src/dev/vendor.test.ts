import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { version } from "react";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assetPath } from "./emulator";
import { IMPORT_MAP, ROUTES } from "./protocol";
import { HIGHLIGHT_ENTRIES, MARKDOWN_ENTRIES, REACT_ENTRIES, vendoredModules } from "./vendored";

/**
 * The modules `block-kit dev` builds from installed packages, loaded the way the page loads them:
 * as ES modules from one directory, in a DOM. React comes from the React the suite runs on, so the
 * React 18 run (tools/react-18) checks React 18's files.
 */

const SRC = join(import.meta.dirname, "..");
const REACT_FROM = process.env.BLOCK_KIT_DEV_REACT_FROM ?? import.meta.url;

/** Every non-test source file under `dir`, leaving out the emulator unless asked for. */
function sources(dir: string, skipDev = true): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return skipDev && entry.name === "dev" ? [] : sources(path, skipDev);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes(".test") ? [path] : [];
  });
}

/** The names a file imports as values from `specifier`, e.g. `useState` from "react". */
function namedImports(source: string, specifier: string): string[] {
  const pattern = new RegExp(`import\\s+(type\\s+)?\\{([^}]*)\\}\\s*from\\s*"${specifier}"`, "g");
  return [...source.matchAll(pattern)].flatMap((match) =>
    match[1]
      ? []
      : match[2]!
          .split(",")
          .map((part) => part.trim())
          .filter((part) => part !== "" && !part.startsWith("type "))
          .map((part) => part.split(/\s+as\s+/)[0]!),
  );
}

const vendored = vendoredModules([REACT_FROM], import.meta.url);

// The files go in a directory under node_modules, where Vitest imports them as plain ES modules.
// It's made only once the suite runs, and removed afterwards whether or not the tests pass; a file
// that fails before its tests run (at import or collection) never makes one.
let dir = "";
beforeAll(() => {
  dir = realpathSync(mkdtempSync(join(SRC, "..", "node_modules", ".block-kit-dev-")));
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  for (const [file, source] of vendored ?? []) writeFileSync(join(dir, file), source);
});
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** Imports a vendored file as the page would, as an ES module. The DOM is jsdom's. */
const load = (file: string): Promise<Record<string, unknown>> =>
  import(/* @vite-ignore */ pathToFileURL(join(dir, file)).href);

describe("the React block-kit dev serves", () => {
  const code = [...sources(SRC), ...sources(join(SRC, "dev", "ui"), false)].map((file) =>
    readFileSync(file, "utf8"),
  );

  it("is the React the project has installed", async () => {
    expect(vendored).toBeDefined();
    expect((await load("react.js")).version).toBe(version);
  });

  it.each(Object.entries(REACT_ENTRIES))(
    "%s defines every name the package imports from %s",
    async (file, specifier) => {
      const used = new Set(code.flatMap((source) => namedImports(source, specifier)));
      if (specifier === "react/jsx-runtime")
        for (const name of ["jsx", "jsxs", "Fragment"]) used.add(name);
      // Imported by name, as the page's modules do: a name the file doesn't export is a
      // SyntaxError. (Vitest would fill a namespace object in from the default export.)
      const probe = `probe-${file}`;
      writeFileSync(
        join(dir, probe),
        `import { ${[...used].join(", ")} } from "./${file}";\nexport default { ${[...used].join(", ")} };\n`,
      );
      const values = (await load(probe)).default as Record<string, unknown>;
      const missing = [...used].filter((name) => values[name] === undefined);
      expect(missing).toEqual([]);
    },
  );

  it("is one React, in production mode, that renders into the DOM", async () => {
    const { jsx } = (await load("react-jsx-runtime.js")) as {
      jsx: (...args: unknown[]) => unknown;
    };
    const { createRoot } = (await load("react-dom-client.js")) as {
      createRoot: (node: Element) => { render: (element: unknown) => void; unmount: () => void };
    };
    const { useState } = (await load("react.js")) as { useState: <T>(value: T) => [T] };
    // A hook only works when react-dom and the component share one copy of React.
    function Greeting() {
      const [name] = useState("Ada Lovelace");
      return jsx("p", { children: `Hello, ${name}` });
    }
    const node = document.createElement("div");
    const root = createRoot(node);
    root.render(jsx(Greeting, {}));
    await expect.poll(() => node.textContent).toBe("Hello, Ada Lovelace");
    root.unmount();
    // Development builds would be in the registry too, and so would the `checkDCE` wrapper that
    // makes React DevTools warn about a build without dead code elimination.
    const registry = vendored!.get("commonjs.js")!;
    expect(registry).not.toContain(".development.js");
    expect(registry).not.toContain("checkDCE");
  });
});

describe("the markdown packages block-kit dev serves", () => {
  it("parse GFM", async () => {
    const { fromMarkdown } = await load("mdast-util-from-markdown.js");
    const { gfmFromMarkdown } = await load("mdast-util-gfm.js");
    const { gfm } = await load("micromark-extension-gfm.js");
    const tree = (fromMarkdown as (text: string, options: object) => unknown)("~~x~~", {
      extensions: [(gfm as () => unknown)()],
      mdastExtensions: [(gfmFromMarkdown as () => unknown)()],
    });
    expect(JSON.stringify(tree)).toContain('"type":"delete"');
  });
});

describe("the page's import map", () => {
  const manifest = JSON.parse(readFileSync(join(SRC, "..", "package.json"), "utf8")) as {
    dependencies: Record<string, string>;
    peerDependencies: Record<string, string>;
    exports: Record<string, string>;
  };

  it("maps every runtime dependency and peer dependency of the package", () => {
    // @slack/types only has types, so nothing imports it at runtime.
    const runtime = [
      ...Object.keys(manifest.dependencies),
      ...Object.keys(manifest.peerDependencies),
    ].filter((name) => name !== "@slack/types");
    // The package imports Shiki by its subpaths only (shiki/core and the like).
    const mapped = Object.keys(IMPORT_MAP).map((specifier) =>
      specifier.startsWith("shiki/") ? "shiki" : specifier,
    );
    expect(mapped).toEqual(expect.arrayContaining(runtime));
    for (const name of ["react/jsx-runtime", "react-dom/client", "@nkootstra/block-kit"]) {
      expect(IMPORT_MAP).toHaveProperty([name]);
    }
  });

  it("points only at files block-kit dev serves", () => {
    const dist = Object.values(manifest.exports)
      .filter((path) => path.startsWith("./dist/") && path.endsWith(".js"))
      .map((path) => path.slice("./dist/".length));
    const unserved = Object.values(IMPORT_MAP).filter((target) => {
      const file = target.slice(ROUTES.assets.length);
      return !target.startsWith(ROUTES.assets) || !(vendored!.has(file) || dist.includes(file));
    });
    expect(unserved).toEqual([]);
    expect([...vendored!.keys()]).toEqual(
      expect.arrayContaining([
        ...Object.keys(REACT_ENTRIES),
        ...Object.keys(MARKDOWN_ENTRIES),
        ...Object.keys(HIGHLIGHT_ENTRIES),
      ]),
    );
  });

  it("serves every vendored file, and nothing outside the page's files and fonts", () => {
    expect([...vendored!.keys()].filter((file) => !assetPath(file))).toEqual([]);
    expect(assetPath("index.js")).toBe(true);
    expect(assetPath("parser-C5UVWyVt.js")).toBe(true);
    expect(assetPath("styles.css")).toBe(true);
    expect(assetPath("fonts/roboto-mono/400.css")).toBe(true);
    expect(assetPath("fonts/roboto-mono/files/roboto-mono-latin-400-normal.woff2")).toBe(true);
    expect(assetPath("cli.js")).toBe(false);
    expect(assetPath("../package.json")).toBe(false);
    expect(assetPath("fonts/lato/../../../secret.css")).toBe(false);
    expect(assetPath("fonts/other/400.css")).toBe(false);
    // Lato is the package's own, not Fontsource's 1.104.
    expect(assetPath("fonts/lato/400.css")).toBe(false);
    expect(assetPath("index.js.map")).toBe(false);
  });
});

describe("the Lato block-kit dev serves", () => {
  it("is the package's fonts.css, with every file it names reachable by the page", () => {
    const css = readFileSync(join(SRC, "..", "fonts", "fonts.css"), "utf8");
    const files = [...css.matchAll(/url\("\.\/([\w-]+\.woff2)"\)/g)].map((m) => m[1]!);
    expect(files.length).toBeGreaterThan(0);
    expect(assetPath("package-fonts/fonts.css")).toBe(true);
    expect(files.filter((file) => !assetPath(`package-fonts/${file}`))).toEqual([]);
    expect(assetPath("package-fonts/../package.json")).toBe(false);
    expect(assetPath("package-fonts/OFL.txt")).toBe(false);
  });
});

describe("the code highlighter block-kit dev serves", () => {
  it("highlights a language it loads on demand", async () => {
    const { createHighlighterCore } = (await load("shiki-core.js")) as {
      createHighlighterCore: (options: object) => Promise<{
        loadLanguage: (lang: unknown) => Promise<void>;
        codeToTokens: (
          code: string,
          options: object,
        ) => { tokens: { content: string; color?: string }[][] };
      }>;
    };
    const { createJavaScriptRegexEngine } = (await load("shiki-engine-javascript.js")) as {
      createJavaScriptRegexEngine: () => unknown;
    };
    const { bundledLanguages } = (await load("shiki-langs.js")) as {
      bundledLanguages: Record<string, () => Promise<unknown>>;
    };
    const theme = {
      name: "t",
      settings: [
        { settings: { foreground: "#000000" } },
        { scope: ["string"], settings: { foreground: "#137700" } },
      ],
    };
    const core = await createHighlighterCore({
      themes: [theme],
      langs: [],
      engine: createJavaScriptRegexEngine(),
    });
    await core.loadLanguage(bundledLanguages.typescript!);
    const [line] = core.codeToTokens('let s = "hi";', {
      lang: "typescript",
      theme: "t",
      // The first run of a grammar in a busy suite can pass Shiki's default 500ms.
      tokenizeTimeLimit: 0,
    }).tokens;
    expect(line!.find((token) => token.content === '"hi"')?.color).toBe("#137700");
  });
});
