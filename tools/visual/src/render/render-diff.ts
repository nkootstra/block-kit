/**
 * Renders every fixture with two builds of the library, in light and dark, and keeps the renders
 * that differ: how a pull request changes what users see.
 *
 *   bun tools/visual/src/render/render-diff.ts --base=<packages/block-kit of the base checkout>
 *     [--head=<packages/block-kit, default this checkout's>] [--out=test-results/render-diff]
 *     [fixture-prefix...]
 *
 * The fixtures always come from this checkout, so both builds render the same payloads. Two builds
 * that bundle to the same page are rendered once. For each changed fixture and theme it writes
 * `<fixture>.<theme>.{before,after,diff}.png`; manifest.json lists them, plus the renders that
 * failed.
 */
import { isFixturePayload } from "../lock";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Glob } from "bun";
import { diffPngs } from "./diff";
import { PageLoadError } from "./pageServer";
import { createRenderer, type Theme } from "./renderer";
import { option, positional } from "../args";
import { FIXTURES, PACKAGE, ROOT } from "../paths";

const THEMES: Theme[] = ["light", "dark"];
/** Renders in progress at once, each with both builds: one per core of a CI runner. */
const AT_ONCE = 4;

export interface Manifest {
  /** Fixture × theme pairs rendered with both builds. */
  rendered: number;
  changed: { fixture: string; theme: Theme; changedPixels: number }[];
  /** Pairs that didn't render, and pairs that did but then crashed or hung their page. */
  failed: { fixture: string; theme: Theme; error: string }[];
}

/** What became of a pair: `changedPixels` once both builds drew it, `error` when either failed. */
interface Outcome {
  changedPixels?: number;
  error?: string;
}

export async function renderDiff(options: {
  base: string;
  head: string;
  out: string;
  only?: string[];
  /** The renderer's `timeout`. */
  timeout?: number;
}): Promise<Manifest> {
  const fixtures = await listFixtures(options.only ?? []);
  const { timeout } = options;
  const [before, after] = await Promise.all([
    createRenderer(options.base, { timeout }),
    createRenderer(options.head, { timeout }),
  ]);
  // Two builds with the same page draw the same, so one of them is enough to find the fixtures
  // that fail. A pull request that leaves the library alone takes this path.
  const same = before.page === after.page;
  if (same) console.log("Both builds are the same, so only one is rendered.");
  const jobs = fixtures.flatMap((fixture) => THEMES.map((theme) => ({ fixture, theme })));
  /** By job, so the manifest lists them in the fixtures' order, whichever finished first. */
  const outcomes: Outcome[] = [];
  const queue = jobs.entries();
  const work = async () => {
    // Every worker takes its next job from the same iterator.
    for (const [i, { fixture, theme }] of queue) {
      const json = await Bun.file(join(FIXTURES, `${fixture}.json`)).text();
      let pngs: [Buffer, Buffer];
      const outcome: Outcome = (outcomes[i] = {});
      const onBroken = (err: Error) => {
        outcome.error = `Its page broke after it was drawn: ${firstLine(err)}`;
      };
      try {
        const head = after.render(json, theme, onBroken);
        pngs = await Promise.all([same ? head : before.render(json, theme, onBroken), head]);
      } catch (err) {
        // Not this fixture's fault, and nothing the page drew can be trusted: fail the run.
        if (err instanceof PageLoadError) throw err;
        outcome.error = firstLine(err as Error);
        continue;
      }
      // Most renders are the same file, which saves decoding both.
      if (pngs[0].equals(pngs[1])) {
        outcome.changedPixels = 0;
        continue;
      }
      const { image, changedPixels } = diffPngs(...pngs);
      outcome.changedPixels = changedPixels;
      if (changedPixels === 0) continue;
      const file = join(options.out, `${fixture}.${theme}`);
      await mkdir(dirname(file), { recursive: true });
      await Promise.all([
        writeFile(`${file}.before.png`, pngs[0]),
        writeFile(`${file}.after.png`, pngs[1]),
        writeFile(`${file}.diff.png`, image),
      ]);
    }
  };
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, work));
  } finally {
    await Promise.all([before.close(), after.close()]);
  }
  const manifest: Manifest = { rendered: 0, changed: [], failed: [] };
  for (const [i, job] of jobs.entries()) {
    const { changedPixels, error } = outcomes[i]!;
    if (error !== undefined) manifest.failed.push({ ...job, error });
    if (changedPixels === undefined) continue;
    manifest.rendered++;
    if (changedPixels > 0) manifest.changed.push({ ...job, changedPixels });
  }
  await mkdir(options.out, { recursive: true });
  await writeFile(join(options.out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

const firstLine = (err: Error) => err.message.split("\n")[0] ?? "";

async function listFixtures(prefixes: string[]): Promise<string[]> {
  const names: string[] = [];
  for await (const path of new Glob("**/*.json").scan(FIXTURES)) {
    if (!isFixturePayload(path)) continue;
    const name = path.replace(/\.json$/, "");
    if (prefixes.length === 0 || prefixes.some((p) => name.startsWith(p))) names.push(name);
  }
  return names.toSorted();
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const base = option(args, "base");
  if (!base) {
    console.error(
      "Usage: render-diff.ts --base=<packages/block-kit> [--head=…] [--out=…] [prefix…]",
    );
    process.exit(1);
  }
  const manifest = await renderDiff({
    base: resolve(base),
    head: resolve(option(args, "head") ?? PACKAGE),
    out: resolve(option(args, "out") ?? join(ROOT, "test-results/render-diff")),
    only: positional(args),
  });
  console.log(
    `${manifest.rendered} renders, ${manifest.changed.length} changed, ${manifest.failed.length} failed`,
  );
  for (const c of manifest.changed)
    console.log(`  changed ${c.fixture} (${c.theme}): ${c.changedPixels} px`);
  for (const f of manifest.failed) console.log(`  failed  ${f.fixture} (${f.theme}): ${f.error}`);
}
