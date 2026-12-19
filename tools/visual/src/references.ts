/**
 * Checks every reference snapshot against fixtures/references.lock.json (see lock.ts):
 *
 *   bun tools/visual/src/references.ts [--check]
 *
 * --check exits non-zero when a reference is stale, edited by hand, or untracked, when a payload or
 * behaviour recording or a probe is misnamed, has no fixture or shows the Builder's workspace
 * (recordings.ts), when a reference records a Lato other than Lato 3, the one the package ships
 * (fontFaces.ts), or when a fixture, doc, site or playground source or package test shows an image
 * that isn't one of our samples on cdn.block-kit.dev with a committed copy (samples.ts).
 */
import { otherLato } from "./fontFaces";
import { readLock, readPayloads, readReferences, verify } from "./lock";
import { checkRecordings } from "./recordings";
import { checkSampleImages, readSampleSources } from "./samples";
import { FIXTURES } from "./paths";

const check = process.argv.includes("--check");
const [lock, references, payloads, sources] = await Promise.all([
  readLock(),
  readReferences(),
  readPayloads(),
  readSampleSources(),
]);
const { problems, uncaptured } = verify(lock, references, payloads);
const recordings = await checkRecordings(FIXTURES, payloads);

console.log(`${references.size} reference snapshots, ${payloads.size} fixtures`);
if (uncaptured.length > 0) {
  console.log(`\nNot captured in Block Kit Builder yet:\n  ${uncaptured.join("\n  ")}`);
}
if (problems.length > 0) {
  console.error(
    `\nReferences that no longer show Slack's rendering of their fixture:\n  ${problems
      .map((p) => `${p.name}: ${p.message}`)
      .join("\n  ")}`,
  );
  console.error("\nOnly maintainers recapture references; see tools/visual/README.md.");
} else {
  console.log("\nEvery reference matches its fixture.");
}

if (recordings.length > 0) {
  console.error(
    `\nRecordings and probes to fix:\n  ${recordings.map((p) => `${p.name}: ${p.message}`).join("\n  ")}`,
  );
} else {
  console.log("Every payload recording, behaviour recording and probe names a fixture.");
}

const fonts = [...references].flatMap(([name, html]) =>
  otherLato(html).map((file) => `${name}: ${file}`),
);
if (fonts.length > 0) {
  console.error(
    `\nReferences on a Lato other than Lato 3, the one the package ships:\n  ${fonts.join("\n  ")}`,
  );
  console.error(
    "\nOurs is drawn with the package's Lato 3: recapture them (tools/visual/README.md).",
  );
} else {
  console.log("Every reference records Lato 3.");
}

const images = checkSampleImages(sources);
if (images.length > 0) {
  console.error(
    `\nImages that aren't samples on cdn.block-kit.dev:\n  ${images
      .map((p) => `${p.file}: ${p.url} ${p.message}`)
      .join("\n  ")}`,
  );
  console.error("\nfixtures/assets/samples/CREDITS.md explains how to add one.");
} else {
  console.log(`Every image in ${sources.size} sources is a committed sample or a placeholder.`);
}

if (
  check &&
  (problems.length > 0 || recordings.length > 0 || fonts.length > 0 || images.length > 0)
)
  process.exit(1);
