// Writes what the Fidelity page (docs/fidelity.mdx) and its badge show, from the files committed
// under fixtures/ (tools/visual/src/fidelity/public.ts reads them). Runs before `blume build` and
// `blume dev`; nothing it writes is committed, so no number on the page is maintained by hand:
// - `generated/fidelity.json`: the report, the page's column labels, the comparison's tolerance
//   and each type's docs page, imported by components/Fidelity.astro.
// - `public/fidelity.json`: a shields.io endpoint badge, served at /fidelity.json.
// turbo.json lists fixtures/ and the harness as the build's inputs, so a cached build can't ship
// stale numbers.
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { TOLERANCE } from "../../../tools/visual/src/baseline.ts";
import {
  badge,
  readPublicReport,
  VARIANT_LABELS,
  VARIANTS,
} from "../../../tools/visual/src/fidelity/public.ts";
import { docsPath } from "../components/fidelity-docs.ts";

const root = resolve(import.meta.dir, "..");
const report = await readPublicReport();

// A type's docs page, when the docs have one.
const docs = Object.fromEntries(
  report.types.flatMap((t) => {
    const path = docsPath(t.id, t.kind);
    return existsSync(join(root, "docs", `${path}.mdx`)) ? [[t.id, path]] : [];
  }),
);

await mkdir(join(root, "generated"), { recursive: true });
await writeFile(
  join(root, "generated", "fidelity.json"),
  `${JSON.stringify({ report, variants: VARIANTS, labels: VARIANT_LABELS, tolerance: TOLERANCE, docs }, null, 2)}\n`,
);
await writeFile(
  join(root, "public", "fidelity.json"),
  `${JSON.stringify(badge(report), null, 2)}\n`,
);
console.log(`fidelity: ${report.references} captures, last on ${report.captured.last ?? "never"}`);
