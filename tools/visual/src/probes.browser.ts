// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { createHarness, type Harness } from "./interaction/harness";
import { fixture } from "./interaction/helpers";
import { locate } from "./probes";

let harness: Harness;
beforeAll(async () => {
  harness = await createHarness("chromium");
}, 120_000);
afterEach(() => harness?.closePages());
afterAll(() => harness?.close());

describe("a probe's target in our rendering", () => {
  const altOf = async (name: string, target: { role: string; name: string }) => {
    const page = await harness.open(await fixture(name));
    return (await locate(page, target)).getAttribute("alt");
  };

  // extra/fidelity/image/small-alt@accessory-hover and @context-image-hover
  it.each(["A cat looking up", "Warning"])("is the image with the alt text %s", async (name) => {
    expect(await altOf("extra/fidelity/image/small-alt", { role: "img", name })).toBe(name);
  });

  // Slack's image block is a link without a text; "Open in new window" beside it has one.
  it("is the first image block for Slack's link around it", async () => {
    const link = { role: "link", name: "" };
    expect(await altOf("extra/fidelity/image/alt-tooltip", link)).toBe("A laptop");
  });

  it("isn't found when no element has its name", async () => {
    const other = altOf("extra/fidelity/image/small-alt", { role: "img", name: "A dog" });
    expect(await other.catch((error: Error) => error.message)).toBe(
      'our rendering has no img "A dog"',
    );
  });
});
