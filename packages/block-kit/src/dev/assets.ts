import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PACKAGE_FONTS } from "./protocol";

/**
 * The package's own fonts directory, found from the URL of the file that runs: next to dist/ once
 * built, two levels up from the source.
 */
export function packageFontsDir(from: string): string {
  const candidates = ["../fonts/", "../../fonts/"].map((path) => new URL(path, from));
  return fileURLToPath(
    candidates.find((url) => existsSync(new URL("fonts.css", url))) ?? candidates[0]!,
  );
}

export interface AssetSources {
  /** Modules built from installed packages, by the path the page asks for. */
  vendored: Map<string, string>;
  /** Where each installed `@fontsource` package is. */
  fonts: Map<string, string>;
  /** The package's own fonts directory. */
  packageFonts: string;
  /** The URL of the CLI, next to the rest of dist/. */
  distBase: string;
}

/**
 * Reads what the page asks for under `ROUTES.assets`. `assetPath` has vetted `path`. React and the
 * markdown packages come from their installs, the fonts from the package's fonts directory and
 * the `@fontsource` packages, and the rest (dev-page.js, index.js and its chunks, transport.js,
 * styles.css) from dist/, next to the CLI.
 */
export function createReadAsset({ vendored, fonts, packageFonts, distBase }: AssetSources) {
  return async (path: string): Promise<Uint8Array<ArrayBuffer> | undefined> => {
    const module = vendored.get(path);
    if (module !== undefined) return new TextEncoder().encode(module);
    const own = path.startsWith(PACKAGE_FONTS) ? path.slice(PACKAGE_FONTS.length) : undefined;
    const font = /^fonts\/([\w-]+)\/(.+)$/.exec(path);
    const dir = font ? fonts.get(font[1]!) : undefined;
    const file =
      own !== undefined
        ? join(packageFonts, own)
        : font
          ? dir && join(dir, font[2]!)
          : new URL(`./${path}`, distBase);
    if (!file) return undefined;
    try {
      return new Uint8Array(await readFile(file));
    } catch {
      return undefined;
    }
  };
}
