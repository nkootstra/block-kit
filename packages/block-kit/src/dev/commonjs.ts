import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

/**
 * Serves installed CommonJS packages (React and React DOM, which ship no ES modules) to the
 * `block-kit dev` page, so the package doesn't have to carry a browser build of them.
 *
 * `commonJsModules(base, entries)` resolves each entry from `base` the way Node would, follows the
 * static `require("…")` calls of every file it reaches, and returns ES modules for the page: a
 * shared registry (`commonjs.js`) that runs the files as CommonJS, and one module per entry that
 * re-exports its `module.exports`. The page's import map points the bare specifiers at those.
 *
 * Only production builds are served. A file that does nothing but pick between a package's
 * production and development build (React's `index.js` and `jsx-runtime.js`, React DOM's
 * `index.js` and `client.js`, Scheduler's `index.js`) is replaced by the production file it would
 * pick. Its development twin is never reached, and React DevTools doesn't mistake the leftover
 * `checkDCE` for a build that skipped dead code elimination.
 */
export function commonJsModules(
  base: string,
  entries: Record<string, string>,
): Map<string, string> {
  const ids = new Map<string, number>();
  const defs: string[] = [];
  const deps: Record<string, number>[] = [];

  function visit(resolved: string): number {
    const file = productionBuild(resolved) ?? resolved;
    const known = ids.get(file);
    if (known !== undefined) return known;
    const id = defs.length;
    ids.set(file, id);
    defs.push("");
    deps.push({});
    const source = readFileSync(file, "utf8");
    const require = createRequire(file);
    const map: Record<string, number> = {};
    for (const [, specifier] of source.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)) {
      if (specifier! in map) continue;
      if (specifier!.endsWith(".development.js")) continue;
      try {
        map[specifier!] = visit(require.resolve(specifier!));
      } catch {
        // A require the production build never reaches (an optional or Node-only module).
      }
    }
    deps[id] = map;
    defs[id] = `function (module, exports, require) {\n${source}\n}`;
    return id;
  }

  const require = createRequire(base);
  const roots: Record<string, number> = {};
  const names: Record<string, string[]> = {};
  for (const [file, specifier] of Object.entries(entries)) {
    const path = require.resolve(specifier);
    roots[file] = visit(path);
    // The names to re-export: what the file the page runs exports when Node loads it. Loading the
    // entry itself would give the development build's names, such as `act`, which production
    // builds leave out.
    names[file] = Object.keys(require(productionBuild(path) ?? path) as object).filter((name) =>
      /^[A-Za-z_$][\w$]*$/.test(name),
    );
  }

  const registry = `const process = { env: { NODE_ENV: "production" } };
const defs = [${defs.join(",\n")}];
const deps = ${JSON.stringify(deps)};
const cache = [];
export function load(id) {
  if (cache[id]) return cache[id].exports;
  const module = (cache[id] = { exports: {} });
  defs[id].call(module.exports, module, module.exports, (specifier) => {
    if (!(specifier in deps[id])) throw new Error("block-kit dev: can't load " + specifier);
    return load(deps[id][specifier]);
  });
  return module.exports;
}
`;
  const out = new Map([["commonjs.js", registry]]);
  for (const [file, id] of Object.entries(roots)) {
    const list = names[file]!.filter((name) => name !== "default");
    out.set(
      file,
      `import { load } from "./commonjs.js";
const m = load(${id});
export default m;
export const { ${list.join(", ")} } = m;
`,
    );
  }
  return out;
}

/**
 * The production build `file` picks, when that's all it does:
 * `if (process.env.NODE_ENV === "production") { module.exports = require("./cjs/x.production.js") }`
 * with a development build in the other branch, and no exports of its own.
 */
function productionBuild(file: string): string | undefined {
  const source = readFileSync(file, "utf8");
  if (!source.includes(".development.js") || /\bexports\.\w+\s*=/.test(source)) return undefined;
  const pick =
    /module\.exports\s*=\s*require\(\s*(["'])([^"']+\.production(?:\.min)?\.js)\1\s*\)/.exec(
      source,
    );
  return pick ? createRequire(file).resolve(pick[2]!) : undefined;
}
