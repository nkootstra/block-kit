// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
import { describe, expect, it } from "bun:test";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderDiff } from "./render-diff";
import { BREAK_PAGE, stubLibrary, watchPages } from "./stubLibrary";
import { PACKAGE } from "../paths";

// Boxes instead of text, so the pixel counts are the same on every machine. Of the four message
// fixtures, approval and deploy-approval have an actions block.
const box = (height: string, before = "") =>
  stubLibrary(`
    const has = (type) => blocks.some((block) => block.type === type);
    ${before}
    return h("div", { style: { height: ${height}, background: "#36c" } });`);

/** Leaves a font that failed to load in the page of each fixture with an actions block. */
const BROKEN = `useEffect(() => {
      if (!has("actions")) return;
      const font = new FontFace("Broken", "url(data:,)");
      document.fonts.add(font);
      font.load().catch(() => {});
    }, []);`;

describe("renderDiff", () => {
  it("reports no changes when both sides are the same build", async () => {
    const out = await mkdtemp(join(tmpdir(), "render-diff-"));
    const manifest = await renderDiff({ base: PACKAGE, head: PACKAGE, out, only: ["message/"] });
    // Four message fixtures (approval, deploy-approval, mrkdwn, section-accessory), light and dark.
    expect(manifest).toEqual({ rendered: 8, changed: [], failed: [] });
    expect(await readdir(out)).toEqual(["manifest.json"]);
  }, 60_000);

  it("lists the renders that differ, with their images", async () => {
    const out = await mkdtemp(join(tmpdir(), "render-diff-"));
    const [base, head] = await Promise.all([box("40"), box(`has("actions") ? 50 : 40`)]);
    const manifest = await renderDiff({ base, head, out, only: ["message/"] });
    // Ten more rows of a 600px wide box.
    const changedPixels = 6_000;
    expect(manifest).toEqual({
      rendered: 8,
      changed: [
        { fixture: "message/approval", theme: "light", changedPixels },
        { fixture: "message/approval", theme: "dark", changedPixels },
        { fixture: "message/deploy-approval", theme: "light", changedPixels },
        { fixture: "message/deploy-approval", theme: "dark", changedPixels },
      ],
      failed: [],
    });
    expect(await Bun.file(join(out, "manifest.json")).json()).toEqual(manifest);
    expect((await readdir(join(out, "message"))).toSorted()).toEqual(
      ["approval", "deploy-approval"].flatMap((name) =>
        ["dark", "light"].flatMap((theme) =>
          ["after", "before", "diff"].map((image) => `${name}.${theme}.${image}.png`),
        ),
      ),
    );
  }, 60_000);

  it("lists them in the fixtures' order, whichever finishes first", async () => {
    const out = await mkdtemp(join(tmpdir(), "render-diff-"));
    // The first two fixtures finish well after the other two.
    const slow = `if (has("actions")) for (const end = performance.now() + 500; performance.now() < end; );`;
    const [base, head] = await Promise.all([box("40"), box("50", slow)]);
    const { changed } = await renderDiff({ base, head, out, only: ["message/"] });
    expect(changed.map(({ fixture, theme }) => `${fixture} ${theme}`)).toEqual([
      "message/approval light",
      "message/approval dark",
      "message/deploy-approval light",
      "message/deploy-approval dark",
      "message/mrkdwn light",
      "message/mrkdwn dark",
      "message/section-accessory light",
      "message/section-accessory dark",
    ]);
  }, 60_000);

  it("lists a fixture that fails to render, and goes on with the rest", async () => {
    const out = await mkdtemp(join(tmpdir(), "render-diff-"));
    const [base, head] = await Promise.all([box("40"), box("40", BROKEN)]);
    const manifest = await renderDiff({ base, head, out, only: ["message/"] });
    const error = "Fonts failed to load: Broken";
    expect(manifest).toEqual({
      rendered: 4,
      changed: [],
      failed: [
        { fixture: "message/approval", theme: "light", error },
        { fixture: "message/approval", theme: "dark", error },
        { fixture: "message/deploy-approval", theme: "light", error },
        { fixture: "message/deploy-approval", theme: "dark", error },
      ],
    });
  }, 60_000);

  it.each([
    // Reported when the browser says so, however long a busy machine takes: with a short limit, the
    // limit was sometimes what got reported.
    ["crash", "goto: Page crashed", {}],
    // Nothing reports a hang but the limit.
    ["hang", "Not finished after 5 seconds", { timeout: 5_000 }],
  ] as const)(
    "blames a page that ends in a %s on the fixture that did it, and still lists what changed",
    async (how, error, limit) => {
      const out = await mkdtemp(join(tmpdir(), "render-diff-"));
      const breaking = `useEffect(() => { if (has("actions")) { ${BREAK_PAGE[how]} } }, []);`;
      const [base, head] = await Promise.all([box("40"), box("50", breaking)]);
      const watch = watchPages();
      const only = ["message/approval", "message/mrkdwn"];
      const manifest = await renderDiff({ base, head, out, only, ...limit }).finally(watch.stop);
      const changedPixels = 6_000;
      expect(manifest).toEqual({
        rendered: 4,
        changed: [
          { fixture: "message/approval", theme: "light", changedPixels },
          { fixture: "message/approval", theme: "dark", changedPixels },
          { fixture: "message/mrkdwn", theme: "light", changedPixels },
          { fixture: "message/mrkdwn", theme: "dark", changedPixels },
        ],
        failed: (["light", "dark"] as const).map((theme) => ({
          fixture: "message/approval",
          theme,
          error: `Its page broke after it was drawn: ${error}`,
        })),
      });
    },
    90_000,
  );

  it("renders one side when both are the same build, and both when they differ", async () => {
    const [same, other] = await Promise.all([box("40"), box("41")]);
    const pagesOpened = async (base: string) => {
      const out = await mkdtemp(join(tmpdir(), "render-diff-"));
      const watch = watchPages();
      await renderDiff({ base, head: same, out, only: ["message/approval"] }).finally(watch.stop);
      return watch.pages.length;
    };
    // Its light and dark renders are drawn at the same time, each in a page of its own.
    expect(await pagesOpened(same)).toBe(2);
    expect(await pagesOpened(other)).toBe(4);
  }, 60_000);

  it("still lists the fixtures that fail when both sides are the same build", async () => {
    const out = await mkdtemp(join(tmpdir(), "render-diff-"));
    const same = await box("40", BROKEN);
    const manifest = await renderDiff({ base: same, head: same, out, only: ["message/a"] });
    const error = "Fonts failed to load: Broken";
    expect(manifest).toEqual({
      rendered: 0,
      changed: [],
      failed: [
        { fixture: "message/approval", theme: "light", error },
        { fixture: "message/approval", theme: "dark", error },
      ],
    });
  }, 60_000);
});
