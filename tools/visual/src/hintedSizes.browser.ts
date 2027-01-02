// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Boxes a reference froze at the width of their text, drawn with font hinting on
// (compare.ts --hinting).
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { collectTextRuns } from "./collectTextRuns";
import { contentSizes, releaseSizes } from "./hintedSizes";
import { launchOptions } from "./launch";
import { loadReference } from "./loadReference";
import { compareTextRuns } from "./textRuns";

setDefaultTimeout(30_000);

const SNAPSHOT = await Bun.file(join(import.meta.dir, "snapshot.js")).text();
const PREVIEW = ".p-bkb_preview__message";

let browser: Browser;
let hinted: Page;
let plain: Page;
beforeAll(async () => {
  browser = await chromium.launch(launchOptions());
  [hinted, plain] = await Promise.all([browser.newPage(), browser.newPage()]);
});
afterAll(() => browser.close());

// Hinting changes text widths on Linux only. Here letter spacing does, so these run anywhere.
const wider = (html: string) =>
  html.replace("<body", "<style>*{letter-spacing:0.3px}</style><body");
const preview = (body: string) =>
  `<!doctype html><body style="margin:0;background:#fff"><style>*{box-sizing:border-box}</style><div class="${PREVIEW.slice(1)}" style="width:400px;font:15px/22px sans-serif">${body}</div></body>`;

/** What snapshot.js makes of `body`: every box at the width it has without hinting. */
async function freeze(body: string): Promise<string> {
  await loadReference(plain, preview(body));
  await plain.addScriptTag({ content: `window.sbkSnapshot = ${SNAPSHOT}` });
  return plain.evaluate(() =>
    (window as unknown as { sbkSnapshot: () => Promise<string> }).sbkSnapshot(),
  );
}

/** Loads a reference in both pages and frees its boxes. */
async function loadReleased(reference: string): Promise<void> {
  await loadReference(plain, reference);
  await loadReference(hinted, wider(reference));
  await releaseSizes(hinted, await plain.evaluate(contentSizes));
}

const look = async (area: string) => ({
  runs: await hinted.evaluate(collectTextRuns, area),
  pixels: await hinted.locator(area).screenshot(),
});

/** What the comparison reports for `ours` against Slack's `slack`, with hinting on. */
async function differences(slack: string, ours: string) {
  await loadReleased(await freeze(slack));
  const theirs = await look("#sbk-reference > *");
  await loadReference(hinted, wider(preview(ours)));
  const here = await look(PREVIEW);
  return {
    findings: compareTextRuns(theirs.runs, here.runs).findings,
    samePixels: here.pixels.equals(theirs.pixels),
  };
}
const SAME = { findings: [], samePixels: true };

const width = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => el.getBoundingClientRect().width);

/** The width of each box without hinting and with it, after `loadReleased`. */
const widths = async (selectors: string[]) =>
  Object.fromEntries(
    await Promise.all(
      selectors.map(async (id) => [id, [await width(plain, id), await width(hinted, id)]]),
    ),
  );

// Shapes from Slack's messages and dialogs.
const HEADER = `<div style="display:flex;gap:8px"><b>Your App</b><span style="padding:0 4px;background:#ddd">APP</span><span>12:00 PM</span></div>`;
const button = (label: string, style: string) =>
  `<button style="flex:none;height:36px;min-width:80px;padding:0 12px;margin:0;font:inherit;${style}">${label}</button>`;
/** A dialog's footer, its buttons against the right edge. */
const footer = ({ gap = 12, cancel = "", confirm = "", label = "Send the report" } = {}) =>
  `<div style="display:flex;justify-content:flex-end;gap:${gap}px">${button("Cancel this", `border:1px solid #888;background:#fff;${cancel}`)}${button(label, `border:0;background:#007a5a;color:#fff;${confirm}`)}</div>`;
const cell = (text: string) => `<td style="padding:4px 8px;border:1px solid #888">${text}</td>`;
const TABLE = `<table style="border-collapse:collapse">${[
  ["Region", "Deals won"],
  ["Northern Europe", "12"],
]
  .map((row) => `<tr>${row.map(cell).join("")}</tr>`)
  .join("")}</table>`;
/** The highlighted row of a list, with its key at the end. */
const row = (key = "", column = "") =>
  `<div style="display:flex;width:300px"><span style="flex:1">User One</span><span style="flex:none;margin-left:16px;${column}"><b style="display:inline-grid;justify-items:center;min-width:20px;height:20px;padding:0 4px;border-bottom:1px solid #888;background:#ddd;font:13px/13px sans-serif;${key}">Enter</b></span></div>`;

/** A table's column header: its button fills the column, with the sort caret at the end. */
const columnHeader = ({ caret = "margin-left:auto", width = 184 } = {}) =>
  `<div style="display:flex;width:${width}px"><button style="display:flex;width:100%;height:32px;padding:0 12px;margin:0;border:1px solid #1264a3;background:#fff;font:inherit"><span style="flex:none">Region</span><i style="flex:none;width:16px;height:16px;background:#888;${caret}"></i></button></div>`;
/** A link's card, as wide as its text, with buttons at the end of its top row. */
const card = (buttons = "") =>
  `<div style="display:flex"><div style="display:flex;flex:none;flex-direction:column;align-items:flex-start"><div style="display:flex;justify-content:space-between;width:100%"><b>Link</b><i style="flex:none;width:64px;height:20px;background:#888;${buttons}"></i></div><span>The text that sizes the card</span></div></div>`;

const smallButton = (label: string, css = "", font = "") =>
  `<button class="${font}" style="flex:none;height:28px;padding:0 8px;margin:0;border:1px solid #888;background:#fff;font:inherit;${css}"><div>${label}</div></button>`;
/** A section with a button beside its text, which fills what the button leaves. */
const section = (label: string, css = "") =>
  `<div style="display:flex"><div style="flex:1 1 0">The text of the section</div><div style="display:flex;flex:none;margin-left:8px">${smallButton(label, css)}<i></i></div></div>`;
/** A text and then five Japanese buttons. */
const textAndButtons = (css: string) =>
  `<div style="display:flex"><div style="${css}">The text</div>${smallButton("確認").repeat(5)}</div>`;

describe("a reference's boxes with font hinting on", () => {
  for (const [what, body] of [
    ["a message's name, badge and time", HEADER],
    ["a dialog's buttons", footer()],
    ["a short label at its least width", footer({ label: "OK" })],
    ["a table's columns", TABLE],
    ["the key in a list's highlighted row", row()],
    ["a label in a column", `<div style="display:flex;flex-direction:column">${HEADER}</div>`],
  ] as const) {
    it(`gives ${what} the widths ours has`, async () => {
      // Frozen, the same markup doesn't match itself.
      const reference = await freeze(body);
      await loadReference(hinted, wider(preview(body)));
      const ours = await look(PREVIEW);
      await loadReference(hinted, wider(reference));
      expect((await look("#sbk-reference > *")).pixels.equals(ours.pixels)).toBe(false);

      expect(await differences(body, body)).toEqual(SAME);
    });
  }

  it("leaves the page without hinting as it was", async () => {
    await loadReference(plain, await freeze(HEADER + footer() + TABLE));
    const before = await plain.content();
    expect((await plain.evaluate(contentSizes)).length).toBeGreaterThan(0);
    expect(await plain.content()).toBe(before);
  });
});

// What only hinting changes no longer shows; what differs without it too still has to.
describe("a difference in ours, on boxes that follow their text", () => {
  const RIGHT = footer();
  for (const [what, ours] of [
    ["padding", footer({ confirm: "padding:0 13px" })],
    ["a border Slack's button doesn't have", footer({ confirm: "border:1px solid #007a5a" })],
    ["a missing border", footer({ cancel: "border:0" })],
    ["the gap between two boxes", footer({ gap: 13 })],
    ["font size", footer({ confirm: "font-size:16px" })],
    ["font weight", footer({ confirm: "font-weight:700" })],
    ["a larger least width", footer({ confirm: "min-width:160px" })],
    ["a fixed width", footer({ confirm: "width:150px" })],
  ] as const) {
    it(`reports ${what}`, async () => {
      const { findings, samePixels } = await differences(RIGHT, ours);
      // The buttons stand against the right edge, so a wider one also moves the one before it.
      expect(findings).toContain("x|Cancel this|0");
      expect(samePixels).toBe(false);
    });
  }

  it("reports a smaller least width, where that is what sizes the box", async () => {
    const slack = footer({ label: "OK" });
    expect(await differences(slack, slack)).toEqual(SAME);
    const ours = footer({ label: "OK", confirm: "min-width:78px" });
    expect((await differences(slack, ours)).findings).toContain("x|Cancel this|0");
  });

  // A dialog's Confirm once had this border. Without hinting its label and paddings stay under the
  // least width of 80px, border or not; hinted, "Confirm" is 55px and the border makes it 81px.
  it("reports the border a dialog's Confirm once had", async () => {
    const label = `<span style="display:inline-block;width:55px">Confirm</span>`;
    const slack = footer({ label });
    expect(await differences(slack, slack)).toEqual(SAME);
    const ours = footer({ label, confirm: "border:1px solid transparent" });
    expect((await differences(slack, ours)).findings).toContain("x|Cancel this|0");
  });

  it("reports a column of a table that is 2px wider", async () => {
    const ours = TABLE.replaceAll("padding:4px 8px", "padding:4px 9px");
    expect((await differences(TABLE, ours)).findings).toContain("x|Deals won|0");
  });
});

describe("a difference in ours, in a row that fills its room", () => {
  for (const [what, slack, ours] of [
    ["a column 2px wider", columnHeader(), columnHeader({ width: 186 })],
    ["a caret 2px from its end", columnHeader(), columnHeader({ caret: "margin:0 2px 0 auto" })],
    ["a caret beside the label", columnHeader(), columnHeader({ caret: "margin-left:20px" })],
    ["buttons 2px from the end of a card's row", card(), card("margin-right:2px")],
  ] as const) {
    it(`reports ${what}`, async () => {
      expect(await differences(slack, slack)).toEqual(SAME);
      expect((await differences(slack, ours)).samePixels).toBe(false);
    });
  }
});

describe("a difference in ours, on the key in a list's highlighted row", () => {
  for (const [what, ours] of [
    ["padding", row("padding:0 5px")],
    ["font size", row("font-size:14px")],
    ["font weight", row("font-weight:700")],
    ["a larger least width", row("min-width:60px")],
    ["a column of its own width", row("grid-template-columns:40px")],
    ["the label at the start of its column", row("justify-items:start;min-width:60px")],
    ["room after the key", row("", "margin-right:1px")],
  ] as const) {
    it(`reports ${what}`, async () => {
      const { findings, samePixels } = await differences(row(), ours);
      expect(findings.some((finding) => finding.includes("|Enter|"))).toBe(true);
      expect(samePixels).toBe(false);
    });
  }
});

describe("a box that isn't sized by its text", () => {
  const SPAN = `<span style="display:inline-block">Your App</span>`;

  it("keeps the width Slack gave it", async () => {
    await loadReleased(await freeze(`<div id="fixed" style="width:200px">${SPAN}</div>`));
    expect(await widths(["#fixed"])).toEqual({ "#fixed": [200, 200] });
  });

  it("keeps the width Slack gave a grid's column", async () => {
    const grid = `<span id="grid" style="display:inline-grid;grid-template-columns:60px">${SPAN}</span>`;
    await loadReleased(await freeze(grid));
    expect(await widths(["#grid"])).toEqual({ "#grid": [60, 60] });
  });

  // A box without text stays frozen, so one that took the room beside a label still adds up with
  // it to the width of the box around them: that box looks sized by its content, and isn't.
  it("keeps filling its room, however wide the text in it gets", async () => {
    const inside = `<span>Your App</span><i style="flex:1"></i>`;
    await loadReleased(
      await freeze(
        `<div id="block" style="display:flex">${inside}</div><div style="display:flex"><div id="alone" style="display:flex;flex:1;min-width:0">${inside}</div></div>`,
      ),
    );
    expect(await widths(["#block", "#alone"])).toEqual({
      "#block": [400, 400],
      "#alone": [400, 400],
    });
  });

  it("keeps the width of a popover, which was placed by it", async () => {
    await loadReference(plain, preview(`<span id="text">Your App</span>`));
    const text = await width(plain, "#text");
    const popover = `<div data-sbk-layer="popover" style="position:absolute;left:0;top:0"><div id="tip" style="width:${text}px;font:15px/22px sans-serif;white-space:nowrap">Your App</div></div>`;
    await loadReleased((await freeze(HEADER)).replace("</body>", `${popover}</body>`));
    expect(await widths(["#tip"])).toEqual({ "#tip": [text, text] });
  });

  it("frees nothing when letting go of every box would add up to a visible move", async () => {
    // Each box is a twentieth of a pixel wider than its text, the sixth a quarter further along.
    const loose = (html: string) =>
      html.replace(
        /(width|flex-basis):([\d.]+)px/g,
        (_, name, px) => `${name}:${Number(px) + 0.05}px`,
      );
    const row = `<div style="display:flex">${`<span style="white-space:nowrap">Label</span>`.repeat(6)}</div>`;
    const reference = await freeze(row);
    await loadReference(plain, reference);
    expect(await plain.evaluate(contentSizes)).not.toEqual([]);
    await loadReference(plain, loose(reference));
    expect(await plain.evaluate(contentSizes)).toEqual([]);
  });
});

// The system's font draws a label in a script Slack-Lato doesn't have, and it isn't the one macOS has.
describe("a button whose label another font draws than on macOS", () => {
  const JAPANESE = "確認する";
  /**
   * Every button's place and width, in the reference `slack` freezes to and in `ours`. Each letter
   * of a label is `off` px wider here than where the reference was recorded, except in `.lato`.
   */
  async function buttons(slack: string, ours: string, off: number) {
    const otherFont = (html: string) =>
      html.replace("<body", `<style>button:not(.lato) *{letter-spacing:${off}px}</style><body`);
    const reference = await freeze(slack);
    await loadReference(plain, otherFont(reference));
    await loadReference(hinted, wider(reference));
    await releaseSizes(hinted, await plain.evaluate(contentSizes));
    const boxes = () =>
      hinted.locator("button").evaluateAll((all) =>
        all.map((el) => {
          const { x, width } = el.getBoundingClientRect();
          return { x, width };
        }),
      );
    const theirs = await boxes();
    await loadReference(hinted, wider(preview(ours)));
    return { slack: theirs, ours: await boxes() };
  }
  /** The width each button was recorded with. */
  async function recorded(slack: string) {
    await loadReference(plain, preview(slack));
    return plain
      .locator("button")
      .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().width));
  }
  /** Japanese buttons and then an English one. */
  const row = (count: number, css = "") =>
    `<div style="display:flex">${smallButton("確認").repeat(count)}${smallButton("OK", css, "lato")}</div>`;
  // extra/section/cjk-text: 0.08px over four letters.
  it("follows its label, and the text beside it makes room", async () => {
    const html = section(JAPANESE);
    const { slack, ours } = await buttons(html, html, 0.02);
    expect(slack[0]!.width).toBeCloseTo(ours[0]!.width, 1);
    expect(slack[0]!.x).toBeCloseTo(ours[0]!.x, 1);
  });

  it("follows its label in a row of several", async () => {
    const { slack, ours } = await buttons(row(5), row(5), 0.04);
    slack.forEach((box, i) => {
      expect(box.width).toBeCloseTo(ours[i]!.width, 1);
      expect(box.x).toBeCloseTo(ours[i]!.x, 1);
    });
  });

  for (const [what, off, extra] of [
    ["1.5px wider than its text, after labels 0.4px off", 0.2, 1.5],
    ["0.4px wider than its text, after labels 0.08px off", 0.04, 0.4],
  ] as const) {
    it(`leaves the English button beside five of them its own width, ${what}`, async () => {
      const width = (await recorded(row(5))).at(-1)! + extra;
      const slack = row(5, `width:${width}px`);
      const found = await buttons(slack, row(5), off);
      expect(found.slack.at(-1)!.width).toBeCloseTo(width, 1);
    });
  }

  it("keeps the recorded widths of seven, whose labels add up to more than half a pixel", async () => {
    const before = await recorded(row(7));
    const { slack } = await buttons(row(7), row(7), 0.04);
    slack.forEach((box, i) => expect(box.width).toBeCloseTo(before[i]!, 1));
  });

  it("leaves the text beside five of them a width 0.3px short of its room", async () => {
    const first = () =>
      plain
        .locator("button")
        .first()
        .evaluate((el) => el.getBoundingClientRect().x);
    await loadReference(plain, preview(textAndButtons("flex:1 1 0")));
    const width = (await first()) - 0.3;
    const found = await buttons(
      textAndButtons(`flex:none;width:${width}px`),
      textAndButtons("flex:1 1 0"),
      0.04,
    );
    expect(found.slack[0]!.x).toBeCloseTo(width, 1);
  });

  it("keeps a width 0.2px over a label inside other labels", async () => {
    const nested = `<div><div><div>${JAPANESE}</div></div></div>`;
    const natural = (await recorded(section(nested)))[0]!;
    const slack = section(nested, `text-align:left;padding-right:0;width:${natural - 8 + 0.2}px`);
    const ours = section(nested, "text-align:left;padding-right:0");
    const found = await buttons(slack, ours, -0.02);
    expect(found.slack[0]!.width).toBeCloseTo(natural - 8 + 0.2, 1);
  });

  for (const [what, label, off, css] of [
    ["a label Slack-Lato draws", "Approve it", 0.02, ""],
    ["a label further off than a font explains", JAPANESE, 0.25, ""],
    ["a button Slack gave a width of its own", JAPANESE, 0.02, "width:120px"],
  ] as const) {
    it(`keeps the recorded width with ${what}`, async () => {
      const [before] = await recorded(section(label, css));
      const { slack, ours } = await buttons(section(label, css), section(label), off);
      expect(slack[0]!.width).toBeCloseTo(before!, 1);
      expect(Math.abs(slack[0]!.width - ours[0]!.width)).toBeGreaterThan(0.5);
    });
  }

  it("keeps a width 0.3px over its label, which no font explains", async () => {
    const natural = (await recorded(section(JAPANESE)))[0]!;
    const slack = section(JAPANESE, `width:${natural + 0.3}px`);
    const found = await buttons(slack, section(JAPANESE), 0);
    expect(found.slack[0]!.width).toBeCloseTo(natural + 0.3, 1);
  });
});
