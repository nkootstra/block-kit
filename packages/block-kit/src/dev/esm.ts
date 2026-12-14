import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Serves installed ES module packages to the `block-kit dev` page: the parser chunk's markdown
 * dependencies and the code highlighter's, which the package already installs, so it doesn't
 * carry a browser build of them.
 *
 * `esModules(base, entries)` resolves each entry from `base` as a browser bundler would, with the
 * "browser", "import" and "default" export conditions, and walks the static imports of every file
 * it reaches. It doesn't use Node's resolver, which also applies the conditions Node was started
 * with: under `--conditions=development` it would pick these packages' development builds, which
 * import CommonJS. It follows an `import("…")` of a literal too: Shiki loads each language that
 * way. Each file is served under a flat name (`esm-<n>.js`) with its imports rewritten
 * to those names; an entry gets its own file name that re-exports the resolved module. Specifiers
 * that don't resolve stay as written: in these packages they only occur in JSDoc type comments
 * (`@import {Root} from 'mdast'`).
 */
export function esModules(base: string, entries: Record<string, string>): Map<string, string> {
  const names = new Map<string, string>();
  const out = new Map<string, string>();

  function visit(file: string): string {
    const known = names.get(file);
    if (known) return known;
    const name = `esm-${names.size}.js`;
    names.set(file, name);
    const source = readFileSync(file, "utf8").replace(
      // Not a key or property named `import` (Shiki's language list has `"import": () => import(…)`).
      /(?<![\w$."'])(from\s*|import\s*\(?\s*)(["'])([^"'\n]+)\2/g,
      (match, keyword: string, quote: string, specifier: string) => {
        const target = resolveImport(specifier, file);
        return target ? `${keyword}${quote}./${visit(target)}${quote}` : match;
      },
    );
    out.set(name, source);
    return name;
  }

  const from = base.startsWith("file:") ? fileURLToPath(base) : base;
  for (const [file, specifier] of Object.entries(entries)) {
    const target = resolveImport(specifier, from);
    if (!target) throw new Error(`block-kit dev: can't find ${specifier}`);
    out.set(file, `export * from "./${visit(target)}";\n`);
  }
  return out;
}

const CONDITIONS = new Set(["browser", "import", "default"]);

/** The file `specifier` names when imported from `from`, or `undefined` when there's none. */
function resolveImport(specifier: string, from: string): string | undefined {
  if (specifier.startsWith(".") || specifier.startsWith("/")) {
    const file = resolve(dirname(from), specifier);
    return existsSync(file) ? realpathSync(file) : undefined;
  }
  const parts = specifier.split("/");
  const name = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
  const subpath = `.${specifier.slice(name.length)}`;
  for (let dir = dirname(from); ; dir = dirname(dir)) {
    const root = join(dir, "node_modules", name);
    const manifest = join(root, "package.json");
    if (existsSync(manifest)) {
      const pkg = JSON.parse(readFileSync(manifest, "utf8")) as {
        exports?: unknown;
        module?: string;
        main?: string;
      };
      const target =
        pkg.exports !== undefined
          ? exported(pkg.exports, subpath)
          : subpath === "."
            ? (pkg.module ?? pkg.main ?? "index.js")
            : subpath;
      const file = target && join(root, target);
      return file && existsSync(file) ? realpathSync(file) : undefined;
    }
    if (dirname(dir) === dir) return undefined;
  }
}

/** The target of `subpath` in a package's `exports`, under `CONDITIONS`. */
function exported(exports: unknown, subpath: string): string | undefined {
  const isMap =
    typeof exports === "object" &&
    exports !== null &&
    !Array.isArray(exports) &&
    Object.keys(exports).some((key) => key.startsWith("."));
  if (isMap) return condition((exports as Record<string, unknown>)[subpath]);
  return subpath === "." ? condition(exports) : undefined;
}

/** The first target whose condition applies, in the order the package lists them. */
function condition(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const target = condition(item);
      if (target) return target;
    }
    return undefined;
  }
  if (typeof value !== "object" || value === null) return undefined;
  for (const [key, target] of Object.entries(value)) {
    if (!CONDITIONS.has(key)) continue;
    const found = condition(target);
    if (found) return found;
  }
  return undefined;
}
