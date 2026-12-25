import { expect, it } from "bun:test";
import { collectTextRuns } from "./collectTextRuns";
import { FIXTURES } from "./paths";
import { listReferenceNames, readReference } from "./referenceFile";

// Slack can rename its mark at any time. Without this, the check would then find no card on either
// side of a recording whose links we draw without one, and say nothing.
it("looks for the mark that Slack's recordings have on a link with a card", async () => {
  const mark = collectTextRuns.toString().match(/data-qa=\\?"([\w-]+)\\?"/)?.[1];
  expect(mark).toBeDefined();
  let found = false;
  for (const name of await listReferenceNames(FIXTURES)) {
    found = (await readReference(FIXTURES, name)).includes(`data-qa="${mark}"`);
    if (found) break;
  }
  expect(found, `no recording has data-qa="${mark}"; find Slack's new name for it`).toBe(true);
}, 60_000);
