import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { createReadAsset, packageFontsDir } from "./assets";
import { createEmulator } from "./emulator";
import { ROUTES } from "./protocol";

const PACKAGE = join(import.meta.dirname, "..", "..");
const FONTS_DIR = join(PACKAGE, "fonts");
const AT = (file: string) => pathToFileURL(join(PACKAGE, file)).href;

function emulatorOver(packageFonts: string) {
  return createEmulator({
    requestUrl: "http://127.0.0.1:1/slack/events",
    signingSecret: "secret",
    publicUrl: "http://127.0.0.1:2",
    appName: "Test app",
    readAsset: createReadAsset({
      vendored: new Map(),
      fonts: new Map(),
      packageFonts,
      distBase: AT("dist/cli.js"),
    }),
  });
}

async function get(emulator: ReturnType<typeof emulatorOver>, file: string) {
  return emulator.fetch(new Request(`http://127.0.0.1:2${ROUTES.assets}package-fonts/${file}`));
}

describe("the package's fonts block-kit dev serves", () => {
  it("finds the fonts directory from the built CLI and from the source", () => {
    expect(packageFontsDir(AT("dist/cli.js"))).toBe(`${FONTS_DIR}/`);
    expect(packageFontsDir(AT("src/dev/cli.ts"))).toBe(`${FONTS_DIR}/`);
  });

  it("serves the real fonts.css and a woff2 it names, byte for byte", async () => {
    const emulator = emulatorOver(packageFontsDir(AT("dist/cli.js")));
    const css = readFileSync(join(FONTS_DIR, "fonts.css"));
    const woff2 = /url\("\.\/([\w-]+\.woff2)"\)/.exec(css.toString())![1]!;

    const cssResponse = await get(emulator, "fonts.css");
    expect(cssResponse.status).toBe(200);
    expect(Buffer.from(await cssResponse.arrayBuffer()).equals(css)).toBe(true);

    const fontResponse = await get(emulator, woff2);
    expect(fontResponse.status).toBe(200);
    expect(
      Buffer.from(await fontResponse.arrayBuffer()).equals(readFileSync(join(FONTS_DIR, woff2))),
    ).toBe(true);
  });

  it("answers 404 when the fonts directory is wrong", async () => {
    const emulator = emulatorOver(join(PACKAGE, "nowhere"));
    expect((await get(emulator, "fonts.css")).status).toBe(404);
  });
});
