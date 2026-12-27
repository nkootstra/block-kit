// The Fidelity page as built: components/Fidelity.astro repeats sentences that fidelity-markdown.ts
// writes in the page's Markdown copy. turbo.json builds the docs before it runs the tests.
import { expect, it } from "bun:test";
import { join } from "node:path";
import { textOnlyNote } from "./fidelity-markdown";

const DOCS = join(import.meta.dir, "..");

it("explains on the page why fewer captures have a pixel score than were taken", async () => {
  const { report } = await Bun.file(join(DOCS, "generated/fidelity.json")).json();
  const html = await Bun.file(join(DOCS, "dist/fidelity/index.html")).text();
  const text = html.replaceAll("&#39;", "'").replaceAll("&#x27;", "'");
  expect(text).toContain(`gains a text-run finding.${textOnlyNote(report.textOnly)}`);
});
