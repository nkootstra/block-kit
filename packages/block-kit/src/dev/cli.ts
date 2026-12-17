import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createEmulator } from "./emulator";
import { serve } from "./node";
import { HELP, OptionsError, parseOptions, publicUrl as urlFor } from "./options";
import { FONTS, PACKAGE_FONTS } from "./protocol";
import { vendoredModules } from "./vendored";

/** The package's own fonts directory: next to dist/ once built, two levels up from the source. */
function packageFontsDir(): string {
  const candidates = ["../fonts/", "../../fonts/"].map((p) => new URL(p, import.meta.url));
  return fileURLToPath(
    candidates.find((u) => existsSync(new URL("fonts.css", u))) ?? candidates[0]!,
  );
}

/**
 * Where each `@fontsource` package the page can use is installed: the project's own first, then
 * next to this package. Missing ones are left out and the page uses the system fonts instead.
 */
function findFonts(): Map<string, string> {
  const found = new Map<string, string>();
  const from = [pathToFileURL(join(process.cwd(), "package.json")).href, import.meta.url];
  for (const name of Object.keys(FONTS)) {
    for (const base of from) {
      try {
        found.set(name, dirname(createRequire(base).resolve(`@fontsource/${name}/package.json`)));
        break;
      } catch {
        // Not installed there.
      }
    }
  }
  return found;
}

async function main(argv: string[]): Promise<void> {
  const parsed = await parseOptions(argv, process.env, (path) => readFile(path, "utf8"));
  if (parsed.kind === "help") {
    process.stdout.write(HELP);
    process.exitCode = parsed.exitCode;
    return;
  }
  const { port, host, requestUrl, signingSecret, signingSecretFrom, botToken, appName } =
    parsed.options;

  const fonts = findFonts();
  const packageFonts = packageFontsDir();
  // React from the project's own install first, then the one next to this package.
  const vendored = vendoredModules(
    [pathToFileURL(join(process.cwd(), "package.json")).href, import.meta.url],
    import.meta.url,
  );
  if (!vendored) {
    process.stderr.write(
      "block-kit dev: can't find react and react-dom. Install them next to @nkootstra/block-kit.\n",
    );
    process.exitCode = 1;
    return;
  }
  // `assetPath` has vetted `path`. React and the markdown packages come from their installs, the
  // fonts from the package's fonts directory and the @fontsource packages, and the rest (dev-page.js, index.js and its chunks,
  // transport.js, styles.css) from dist/, next to this file.
  const readAsset = async (path: string) => {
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
          : new URL(`./${path}`, import.meta.url);
    if (!file) return undefined;
    try {
      return new Uint8Array(await readFile(file));
    } catch {
      return undefined;
    }
  };

  // Port 0 picks a free port, known only once listening; the emulator reads it lazily.
  let publicUrl = urlFor(host, port);
  const emulator = createEmulator({
    host,
    requestUrl,
    signingSecret,
    botToken,
    appName,
    get publicUrl() {
      return publicUrl;
    },
    readAsset,
    fonts: [...fonts.keys()],
  });
  const server = await serve(emulator.fetch, { port, host });
  publicUrl = urlFor(host, server.port);

  const secret =
    signingSecretFrom === "default"
      ? signingSecret
      : `(from ${signingSecretFrom === "environment" ? "SLACK_SIGNING_SECRET" : `the ${signingSecretFrom}`})`;
  const appPort = new URL(requestUrl).port || (requestUrl.startsWith("https:") ? "443" : "80");
  process.stdout.write(`
  block-kit dev  ${publicUrl}   (port ${server.port})

  Your app         ${requestUrl}   (port ${appPort})
                   Interactions, events and slash commands go here.
  Start your app with:
    signing secret ${secret}
    bot token      ${botToken ? "(the one you passed)" : "any xoxb- token"}
    Web API URL    ${publicUrl}/api/   (Bolt: clientOptions.slackApiUrl)
  Fonts            ${["Lato 3 (@nkootstra/block-kit/fonts.css)", ...[...fonts.keys()].map((f) => `@fontsource/${f}`)].join(", ")}

`);

  const stop = () => {
    void server.close().then(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(
    (error as { code?: string }).code === "EADDRINUSE"
      ? `block-kit dev: that port is taken. Pick another with --port.\n`
      : error instanceof OptionsError
        ? `block-kit dev: ${message}\nRun block-kit dev --help for the options.\n`
        : `block-kit dev: ${message}\n`,
  );
  process.exit(1);
});
