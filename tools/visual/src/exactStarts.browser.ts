// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Widths that end on half a layout unit: captured on a screen with two device pixels to a CSS
// pixel, as Slack's references are, and laid out again on the comparison's own.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { exactStarts } from "./exactStarts";
import { launchOptions } from "./launch";
import { normalize } from "./normalize";
import { undoRowAllowance } from "./rowAllowance";

setDefaultTimeout(60_000);

const SNAPSHOT = await Bun.file(join(import.meta.dir, "snapshot.js")).text();

let browser: Browser;
/** On a screen like the Builder's was. An emulated one keeps the layout units of the real one. */
let retina: Browser;
let dense: Page;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch(launchOptions());
  page = await browser.newPage({ viewport: { width: 700, height: 900 } });
  const options = launchOptions();
  retina = await chromium.launch({
    ...options,
    args: [...options.args!, "--force-device-scale-factor=2"],
  });
  dense = await (await retina.newContext({ viewport: null })).newPage();
});
afterAll(() => Promise.all([browser.close(), retina.close()]));

// Of any dozen labels some are a whole number of units wide and some end on a half.
const LABELS =
  "Approve,Deny,Select options,View,Edit request,Learn more,Remove,Open,Choose a file,Assign,Pick a date,Send now".split(
    ",",
  );
const document_ = (rows: string, css = "") =>
  `<!doctype html><style>*{box-sizing:border-box}[id]{white-space:nowrap}.row{display:flex;gap:8px;width:432px;margin-bottom:8px;font:15px/22px sans-serif}.icon{flex:none;width:16px}.text{flex:1;min-width:0}.button{flex:none;padding:0 12px;border:1px solid #888}${css}</style>` +
  `<body style="margin:0"><div class="p-bkb_preview__message" style="width:432px">${rows}</div></body>`;

const LAYOUTS = {
  "after the text that fills its row": (label: string, i: number) =>
    `<div class="row"><span class="icon"></span><span class="text"><b id="t${i}">Text</b></span><span class="button"><b id="b${i}">${label}</b></span></div>`,
  "before the text that fills its row": (label: string, i: number) =>
    `<div class="row"><span class="button"><b id="b${i}">${label}</b></span><span class="text"><b id="t${i}">Text</b></span></div>`,
  "in a table": (label: string, i: number) =>
    `<table style="border-spacing:0;font:15px/22px sans-serif"><tr><td style="padding:4px"><b id="b${i}">${label}</b></td><td style="padding:4px"><b id="t${i}">Text</b></td></tr></table>`,
  "in a row with room to spare": (label: string, i: number) =>
    `<div class="row"><span class="button"><b id="b${i}">${label}</b></span><span class="button"><b id="t${i}">Cancel</b></span></div>`,
};
type Layout = keyof typeof LAYOUTS;
const FULL: Layout = "after the text that fills its row";

/** Where each label starts and how wide it is, in layout units. */
const labels = (on: Page) =>
  on.$$eval("[id^=b],[id^=t]", (els) =>
    els.map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const { x, y, width } = range.getBoundingClientRect();
      return { id: el.id, x: x * 64, y: y * 64, width: width * 64 };
    }),
  );
type Places = Awaited<ReturnType<typeof labels>>;

/** The labels that don't start and end where ours do. */
const apart = (reference: Places, ours: Places, units: number) =>
  reference
    .filter((r, i) =>
      (["x", "y", "width"] as const).some((k) => Math.abs(r[k] - ours[i]![k]) > units),
    )
    .map((r) => r.id);

async function capture(rows: string): Promise<string> {
  await dense.setContent(document_(rows));
  await dense.addScriptTag({ content: `window.sbkSnapshot = ${SNAPSHOT};` });
  return normalize(
    await dense.evaluate(() =>
      (window as unknown as { sbkSnapshot: (win: Window) => Promise<string> }).sbkSnapshot(window),
    ),
  );
}

/** The replayed snapshot as it was frozen, and with the rule. */
async function reference(html: string) {
  await page.setContent(html);
  await page.evaluate(undoRowAllowance);
  const frozen = await labels(page);
  const narrowed = await page.evaluate(exactStarts);
  return { frozen, narrowed, exact: await labels(page) };
}

async function ours(rows: string, css?: string): Promise<Places> {
  await page.setContent(document_(rows, css));
  return labels(page);
}

/** As captured before December 2026, with only the transform origin to tell the exact width. */
const older = (html: string) => html.replace(/ data-sbk-width="[^"]*"/g, "");

describe("exactStarts", () => {
  for (const [when, read] of [
    ["with its exact widths", (html: string) => html],
    ["from before they were recorded", older],
  ] as const) {
    it(`starts the buttons of a reference ${when} where ours start`, async () => {
      const rows = LABELS.map(LAYOUTS[FULL]).join("");
      const { frozen, exact, narrowed } = await reference(read(await capture(rows)));
      const same = await ours(rows);
      expect(apart(frozen, same, 0.5).length).toBeGreaterThan(0);
      expect(apart(exact, same, 0.5)).toEqual([]);
      expect(narrowed).toBe(apart(frozen, same, 0.5).length);
    });
  }

  it("reads widths the transform origin prints too coarsely only from the exact ones", async () => {
    const rows = LABELS.map(LAYOUTS[FULL])
      .join("")
      .replaceAll('class="row"', 'class="row" style="width:2600px"');
    const html = await capture(rows);
    const [recorded, before] = [await reference(html), await reference(older(html))];
    const same = await ours(rows);
    expect(before.narrowed).toBe(0);
    expect(recorded.narrowed).toBeGreaterThan(0);
    expect(apart(before.exact, same, 0.5).length - apart(recorded.exact, same, 0.5).length).toBe(
      recorded.narrowed,
    );
  });

  for (const layout of [
    "before the text that fills its row",
    "in a row with room to spare",
    "in a table",
  ] as const) {
    it(`leaves buttons ${layout} as they were, where ours are`, async () => {
      const rows = LABELS.map(LAYOUTS[layout]).join("");
      const { frozen, exact } = await reference(await capture(rows));
      expect(exact).toEqual(frozen);
      expect(apart(exact, await ours(rows), 0.5)).toEqual([]);
    });
  }

  // A hair off every letter, as Linux's emoji is 14.998px wide and not 15: about half a unit at most on
  // a label, so only a column that ends on a half comes out narrower.
  const HAIR = "td{letter-spacing:-0.0006px}";
  const columns = (style = "") =>
    LABELS.map(
      (label, i) =>
        `<table style="border-spacing:0;font:15px/22px sans-serif"><tr><td id="b${i}" style="padding:4px 12px;${style}">${label}</td><td id="t${i}" style="padding:4px 12px">Healthy</td></tr></table>`,
    ).join("");
  const withHair = (html: string) => html.replace("</head>", `<style>${HAIR}</style></head>`);

  it("starts a table's columns where ours start when their text is a hair narrower here", async () => {
    const { frozen, exact, narrowed } = await reference(withHair(await capture(columns())));
    const same = await ours(columns(), HAIR);
    expect(apart(frozen, same, 0.5).length).toBeGreaterThan(0);
    expect(apart(exact, same, 0.5)).toEqual([]);
    expect(narrowed).toBe(apart(frozen, same, 0.5).length);
  });

  // Wider than its place, so the column that wraps is as wide as its longest word.
  const wrapping = LABELS.map(
    (label, i) =>
      `<div style="width:60px;overflow:hidden"><table style="border-spacing:0;font:15px/22px sans-serif"><tr><td style="padding:4px 12px"><b id="b${i}">${label.replaceAll(" ", "")}</b> a b c d</td><td id="t${i}" style="padding:4px 12px;white-space:nowrap">Healthy and on its way</td></tr></table></div>`,
  ).join("");

  it("starts the columns of a table that wraps and doesn't fit where ours start", async () => {
    const { frozen, exact, narrowed } = await reference(withHair(await capture(wrapping)));
    const same = await ours(wrapping, HAIR);
    const starts = (places: Places) => places.filter(({ id }) => id.startsWith("t"));
    expect(apart(starts(frozen), starts(same), 0.5).length).toBeGreaterThan(0);
    expect(apart(starts(exact), starts(same), 0.5)).toEqual([]);
    expect(narrowed).toBe(apart(starts(frozen), starts(same), 0.5).length);
  });

  it("still shows a wrapping column 1px wider in ours", async () => {
    const { exact } = await reference(withHair(await capture(wrapping)));
    const wide = await ours(wrapping.replaceAll('4px 12px"><b', '4px 13px 4px 12px"><b'), HAIR);
    expect(apart(exact, wide, 6)).toEqual(LABELS.map((_, i) => `t${i}`));
  });

  it("leaves a table with a column Slack gave a width of its own", async () => {
    // As wide as the label and a bit, so nothing says how it was rounded.
    const html = withHair(await capture(columns("padding-right:20.0078125px")));
    const own = html.replace(/padding-right:20[\d.]*px/g, "padding-right:12px");
    const { frozen, exact, narrowed } = await reference(own);
    expect(narrowed).toBe(0);
    expect(exact).toEqual(frozen);
  });

  // As a table in its full view (extra/fidelity/table/rows-30@full-table): two device pixels to a
  // pixel give a label half a unit less, and stretching the columns to the table's width multiplies
  // that. A row of several columns also comes out too long, as each one is frozen rounded up.
  const stretched = (count: number, padding = 12) =>
    LABELS.map((label, i) => {
      const cells = Array.from({ length: count }, (_, n) => {
        const text = LABELS[(i + n) % LABELS.length]!;
        const id = n === 0 ? `b${i}` : `t${i}-${n}`;
        return `<td id="${id}" style="padding:4px ${n === 0 ? padding : 12}px">${n === 0 ? label : text}</td>`;
      });
      return `<div style="width:1224px"><table style="width:100%;border-spacing:0;font:15px/22px sans-serif"><tr>${cells.join("")}</tr></table></div>`;
    }).join("");

  for (const count of [2, 6]) {
    it(`starts the ${count} columns of a table that fills a wide place where ours start`, async () => {
      const { frozen, exact } = await reference(await capture(stretched(count)));
      const same = await ours(stretched(count));
      expect(apart(frozen, same, 0.9).length).toBeGreaterThan(0);
      expect(apart(exact, same, 0.1)).toEqual([]);
    });
  }

  it("still shows a column of a stretched table that is a tenth of a pixel wider in ours", async () => {
    const { exact } = await reference(await capture(stretched(2)));
    const wide = await ours(stretched(2, 12.1));
    expect(apart(exact, wide, 6)).toEqual(LABELS.map((_, i) => `t${i}-1`));
  });

  // Up to 3/64px of these come from rounding, so at least 4/64px are left that don't.
  it("leaves a stretched table whose columns Slack recorded 7/64px off", async () => {
    const html = await capture(stretched(2));
    const own = html
      .replace(
        /(<td[^>]*?id="b\d+"[^>]*?[; "]width:\s*)([\d.]+)px/g,
        (_, before, width) => `${before}${Number(width) - 7 / 64}px`,
      )
      .replace(
        /(<td[^>]*?id="t\d+-1"[^>]*?[; "]width:\s*)([\d.]+)px/g,
        (_, before, width) => `${before}${Number(width) + 7 / 64}px`,
      );
    expect(own).not.toBe(html);
    const { frozen, exact, narrowed } = await reference(own);
    expect(narrowed).toBe(0);
    expect(exact).toEqual(frozen);
  });

  it("keeps a frozen width that no exact one explains", async () => {
    const html = older(await capture(LABELS.map(LAYOUTS[FULL]).join("")));
    const { frozen, exact, narrowed } = await reference(
      html.replace(/transform-origin:[^;"]*;?/g, ""),
    );
    expect(narrowed).toBe(0);
    expect(exact).toEqual(frozen);
  });

  // A frozen row, as snapshot.js writes one, of boxes given as [frozen, exact] in layout units.
  const row = (width: number, boxes: [number, number][], text = "") =>
    `<body style="margin:0;font:15px/22px sans-serif"><div style="display:flex;width:${width / 64}px">${boxes
      .map(
        ([frozen, exact]) =>
          `<div style="width:${frozen / 64}px;flex:0 0 ${frozen / 64}px;transform-origin:${exact / 128}px 0">${text}</div>`,
      )
      .join("")}</div></body>`;

  it("leaves a row of columns that shrank, where nothing tells which one was rounded", async () => {
    const boxes: [number, number][] = [
      [3200, 3199.5],
      [3200, 3199.5],
    ];
    const { frozen, exact, narrowed } = await reference(row(6399, boxes, "<b id=b>Two words</b>"));
    expect(narrowed).toBe(0);
    expect(exact).toEqual(frozen);
  });

  // As wide as its padding, 64.5 units, which the snapshot rounds up.
  const FITS = `<div style="width:${65 / 64}px;flex:0 0 ${65 / 64}px;transform-origin:${64.5 / 128}px 0;padding-left:1px;box-sizing:border-box"></div>`;

  it("leaves a row that is longer than its parent by more than the rounding", async () => {
    const html = (width: number) =>
      `<div style="display:flex;width:${width / 64}px"><div style="width:50px;flex:0 0 50px;transform-origin:${3199.5 / 128}px 0"></div>${FITS}</div>`;
    expect((await reference(html(3264))).narrowed).toBe(1);
    expect((await reference(html(3200))).narrowed).toBe(0);
  });

  /** A full row of a box that ends on a half and one its content sizes, frozen half a unit too wide. */
  const fullRow = (box: string, exact: string, row = "") =>
    `<body style="margin:0"><div style="display:flex;width:51px;${row}"><div style="width:50px;flex:0 0 50px;${box}" ${exact}></div>${FITS}</div></body>`;
  const HALF = 3199.5 / 64;

  it("leaves a row that is packed from its middle or its end", async () => {
    const narrowed = async (justify: string) =>
      (await reference(fullRow("", `data-sbk-width="${HALF}"`, `justify-content:${justify}`)))
        .narrowed;
    expect(await narrowed("flex-start")).toBe(1);
    expect(await narrowed("center")).toBe(0);
    expect(await narrowed("flex-end")).toBe(0);
    expect(await narrowed("right")).toBe(0);
  });

  it("takes the exact width from data-sbk-width, also where the transform origin says otherwise", async () => {
    const half = await reference(fullRow("transform-origin:25px 0", `data-sbk-width="${HALF}"`));
    const whole = await reference(
      fullRow(`transform-origin:${HALF / 2}px 0`, `data-sbk-width="50"`),
    );
    expect(half.narrowed).toBe(1);
    expect(whole.narrowed).toBe(0);
  });

  it("leaves a row whose text would wrap in a narrower box", async () => {
    const word = (units: number) =>
      `<i style="display:inline-block;height:9px;width:${units / 64}px"></i>`;
    // Three boxes rounded up by half a unit after it take 1.5 units, its own half makes two. Chromium
    // still keeps a line that is a single unit too long.
    const html = (words: string) =>
      `<body style="margin:0;font-size:0"><div style="display:flex;width:${6593 / 64}px">` +
      `<div style="width:100px;flex:0 0 100px;transform-origin:${6399.5 / 128}px 0">${words}</div>${FITS.repeat(3)}</div></body>`;
    expect((await reference(html(word(3100) + word(3200) + word(3300)))).narrowed).toBe(1);
    expect((await reference(html(word(3200) + word(3200) + word(3300)))).narrowed).toBe(0);
  });

  // The rule moves a box by 1/64px, so what ours does wrong stays as visible as it was.
  for (const [what, css, label = (text: string) => text] of [
    ["a gap 0.25px wider", ".row{gap:8.25px}"],
    ["a gap 1px wider", ".row{gap:9px}"],
    ["padding 0.25px wider", ".button{padding:0 12.25px}"],
    ["padding 1px wider", ".button{padding:0 13px}"],
    ["a font 0.25px larger", ".row{font-size:15.25px}"],
    ["a font 1px larger", ".row{font-size:16px}"],
    ["letters 0.25px further apart", ".row{letter-spacing:0.25px}"],
    ["letters 1px further apart", ".row{letter-spacing:1px}"],
    ["another weight", ".row b{font-weight:400}"],
    ["another text", "", (text: string) => `${text}s`],
  ] as const satisfies [string, string, ((text: string) => string)?][]) {
    it(`still shows ${what} in ours, in the same places`, async () => {
      const rows = LABELS.map(LAYOUTS[FULL]).join("");
      const { frozen, exact } = await reference(await capture(rows));
      const wrong = await ours(LABELS.map((l, i) => LAYOUTS[FULL](label(l), i)).join(""), css);
      const found = apart(exact, wrong, 6);
      expect(found.length).toBeGreaterThanOrEqual(LABELS.length);
      expect(found).toEqual(apart(frozen, wrong, 6));
    });
  }
});
