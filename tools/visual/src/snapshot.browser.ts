// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// snapshot.js freezes the Builder preview into a reference. These cases build small pages the way
// Slack lays them out, snapshot them, replay the snapshot and check it lays out like the original.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { collectTextRuns } from "./collectTextRuns";
import { createHarness, type Harness, settle } from "./interaction/harness";
import { loadReference } from "./loadReference";
import { metaJson } from "./meta";
import { FIXTURES } from "./paths";

setDefaultTimeout(30_000);

const SNAPSHOT = await Bun.file(join(import.meta.dir, "snapshot.js")).text();

let browser: Browser;
let page: Page;
let harness: Harness;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
  harness = await createHarness("chromium");
});
afterAll(async () => {
  await browser.close();
  await harness?.close();
});

interface Box {
  tag: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Every rendered element inside the preview, in document order, relative to it. */
function allBoxes(): Box[] {
  const root = document.querySelector(".p-bkb_preview__message")!;
  const origin = root.getBoundingClientRect();
  // An element inside a hidden one keeps its own display.
  const hidden = (el: Element | null): boolean =>
    !!el && el !== root && (getComputedStyle(el).display === "none" || hidden(el.parentElement));
  return [...root.querySelectorAll("*")]
    .filter((el) => !(el instanceof HTMLScriptElement || el instanceof HTMLStyleElement))
    .filter((el) => !hidden(el))
    .map((el) => {
      const r = el.getBoundingClientRect();
      return {
        tag: el.localName,
        x: r.x - origin.x,
        y: r.y - origin.y,
        width: r.width,
        height: r.height,
      };
    });
}

/** Within half a pixel: a replayed box can land on a neighbouring 1/64px layout unit. */
const sameBox = (a: Box, b: Box) =>
  a.tag === b.tag &&
  (["x", "y", "width", "height"] as const).every((k) => Math.abs(a[k] - b[k]) < 0.5);

/** Where each `[id]` element inside the preview sits relative to it, and how big it is. */
async function boxes() {
  return page.evaluate(() => {
    const root = document.querySelector(".p-bkb_preview__message")!.getBoundingClientRect();
    return Object.fromEntries(
      [...document.querySelectorAll(".p-bkb_preview__message [id]")].map((el) => {
        const r = el.getBoundingClientRect();
        return [el.id, { x: r.x - root.x, y: r.y - root.y, width: r.width, height: r.height }];
      }),
    );
  });
}

/** Runs snapshot.js on the page, as the capture loop does in the Builder. */
async function snapshot(target: Page, options: object = {}): Promise<string> {
  await target.addScriptTag({ content: `window.sbkSnapshot = ${SNAPSHOT};` });
  return target.evaluate(
    (opts) =>
      (
        window as unknown as { sbkSnapshot: (win: Window, o: object) => Promise<string> }
      ).sbkSnapshot(window, opts),
    options,
  );
}

/** Lays `body` out live, snapshots it, replays the snapshot, and returns both layouts. */
async function snapshotAndReplay(body: string) {
  await page.setContent(
    `<!doctype html><body style="margin:0;font:15px sans-serif"><div class="p-bkb_preview__message" style="width:400px">${body}</div></body>`,
  );
  const live = await boxes();
  const html = await snapshot(page);
  await page.setContent(html);
  return { live, replayed: await boxes() };
}

describe("snapshot.js", () => {
  it('never freezes a field without a string value as value="undefined"', async () => {
    // catalog/actions/selects-with-initial-options@open+dark froze its search field that way, and
    // the reference then drew "undefined" in it.
    await page.setContent(
      `<!doctype html><body><div class="p-bkb_preview__message"><input id="field" type="text"></div></body>`,
    );
    await page.evaluate(() =>
      Object.defineProperty(document.getElementById("field"), "value", { get: () => undefined }),
    );
    const html = await snapshot(page);
    expect(html).toMatch(/<input\b[^>]*\bid="field"/);
    expect(html).not.toContain('value="undefined"');
  });

  it("freezes the radio or checkbox the user picked as checked, and no other", async () => {
    // catalog/actions/radio-buttons@pick: a click checks a radio without setting its `checked`
    // attribute, so the reference drew the picked radio empty.
    await page.setContent(
      `<!doctype html><body><div class="p-bkb_preview__message"><input id="a" type="radio" name="r"><input id="b" type="radio" name="r" checked><input id="c" type="checkbox"><input id="d" type="checkbox" checked></div></body>`,
    );
    await page.click("#a");
    await page.click("#c");
    await page.click("#d");
    await page.setContent(await snapshot(page));
    const checked = await page.evaluate(() =>
      [...document.querySelectorAll("input")].map((el) => `${el.id}:${el.checked}`),
    );
    expect(checked).toEqual(["a:true", "b:false", "c:true", "d:false"]);
  });

  it("records the focused field's selected text, and no other field's", async () => {
    // Slack selects a time picker's time when its list opens; a frozen field can't hold that.
    await page.setContent(
      `<!doctype html><body><div class="p-bkb_preview__message"><input id="time" value="1:37 PM"><input id="other" value="Alpha"></div></body>`,
    );
    await page.evaluate(() => {
      const other = document.getElementById("other") as HTMLInputElement;
      other.setSelectionRange(0, 5);
      const time = document.getElementById("time") as HTMLInputElement;
      time.focus();
      time.setSelectionRange(0, 7);
    });
    const html = await snapshot(page);
    expect(html).toMatch(/<input\b[^>]*\bid="time"[^>]*\bdata-sbk-selection="0 7"/);
    expect(html).not.toMatch(/<input\b[^>]*\bid="other"[^>]*\bdata-sbk-selection/);
  });

  it("keeps a field's placeholder in the colour the page gave it", async () => {
    // Slack's typed-into select and text inputs colour their placeholder with ::placeholder, which
    // an inline style can't carry; the references drew it in the browser's grey instead.
    await page.setContent(
      `<!doctype html><style>input::placeholder{color:rgb(154, 155, 158)}</style><body><div class="p-bkb_preview__message"><input id="field" placeholder="Select an item"></div></body>`,
    );
    await page.setContent(await snapshot(page));
    const colour = await page.evaluate(
      () => getComputedStyle(document.getElementById("field")!, "::placeholder").color,
    );
    expect(colour).toBe("rgb(154, 155, 158)");
  });

  it("keeps an outline in the colour the page gave it", async () => {
    // Slack outlines a focused plan pill in its highlight blue (`.toggleBarButton:focus-visible`);
    // without its colour the references replayed the outline in the text colour.
    await page.setContent(
      `<!doctype html><body style="color:rgb(29, 28, 29)"><div class="p-bkb_preview__message"><button id="pill" style="outline:2px solid rgb(18, 100, 163)">Plan</button></div></body>`,
    );
    await page.setContent(await snapshot(page));
    const colour = await page.evaluate(
      () => getComputedStyle(document.getElementById("pill")!).outlineColor,
    );
    expect(colour).toBe("rgb(18, 100, 163)");
  });

  it("keeps a content-sized label on one line when its width is a sub-pixel value", async () => {
    // Slack's input label is a flex item sized to its content. Its used width (100.0625px here)
    // serializes as "100.062px"; frozen at that, the second part no longer fits and wraps.
    const { live, replayed } = await snapshotAndReplay(
      `<div style="display:flex"><label id="label"><span id="name" style="display:inline-block;width:60.0625px"></span><span id="optional" style="display:inline-block;width:40px"></span></label></div>`,
    );
    expect(replayed.optional).toEqual(live.optional);
    expect(replayed.label).toEqual(live.label);
  });

  it("keeps a checkbox label's text on one line in a row its flex layout packed tight", async () => {
    // Slack's checkbox option (catalog/section/checkboxes): a flex label holds the box's wrapper
    // and the text, and the flex layout shrinks the wrapper below its 26px content to fit. Left to
    // size from its content on replay, the wrapper took 4px from the text and it wrapped. This
    // page only approximates Slack's CSS, which the captures don't carry, so it guards the shape;
    // the fixture replays in snapshotReplay/ are what caught the regression class.
    const { live, replayed } = await snapshotAndReplay(
      `<div style="display:flex"><div id="element"><label id="label" style="display:flex;width:149.461px;font:700 15px sans-serif"><span id="box" style="display:block;min-width:0"><input type="checkbox" style="display:flex;flex:none;width:14px;height:14px;margin:3px 8px 3px 4px"></span><span id="text" style="display:block;min-width:0">*this is mrkdwn text*</span></label></div></div>`,
    );
    expect(replayed.text).toEqual(live.text);
    expect(replayed.box).toEqual(live.box);
    expect(replayed.label).toEqual(live.label);
  });

  it("keeps a block's bottom margin that goes through inline elements around it", async () => {
    // Slack wraps a section's text, and the code block or quote in it, in spans. The 4px margin
    // below that block ends up outside the text's box and pushes the Show more button down;
    // frozen at its height, the text kept the margin inside and the button stood 4px higher.
    const { live, replayed } = await snapshotAndReplay(
      `<div><span><div id="text"><span><pre id="pre" style="margin:0 0 4px">One\nTwo</pre></span></div></span><div id="button" style="height:20px">Show more</div></div>`,
    );
    expect(replayed.pre).toEqual(live.pre);
    expect(replayed.text).toEqual(live.text);
    expect(replayed.button).toEqual(live.button);
  });

  it("keeps a wrapping row's items on the row they were laid out on", async () => {
    // Slack's actions block (interactive/update-message) is a wrapping row sized to its buttons.
    // Live, the row came to 207.71875px while its buttons and margins snap to 207.734375px, a
    // layout unit more, and still sat on one line; frozen, the last button dropped to a second
    // row. The snapshot gives such a row a unit per item. Chrome sizes this page's row exactly,
    // so it can't reproduce Slack's shortfall: it checks the extra width keeps every item where
    // it was and the row within half a pixel.
    const button = (id: string, width: string) =>
      `<span id="${id}" style="display:block;flex:none;width:${width};height:28px;margin-right:8px"></span>`;
    const { live, replayed } = await snapshotAndReplay(
      `<div style="display:flex"><div id="row" style="display:flex;flex-wrap:wrap">${button("a", "65.3125px")}${button("b", "56px")}${button("c", "62.41px")}</div></div>`,
    );
    expect(replayed.a).toEqual(live.a);
    expect(replayed.b).toEqual(live.b);
    expect(replayed.c).toEqual(live.c);
    expect(Math.abs(replayed.row!.width - live.row!.width)).toBeLessThan(0.5);
  });

  /** An element's computed min-width and min-height, live and replayed. */
  async function minSizes(body: string, id: string) {
    const read = () =>
      page.evaluate((id) => {
        const cs = getComputedStyle(document.getElementById(id)!);
        return { minWidth: cs.minWidth, minHeight: cs.minHeight };
      }, id);
    await page.setContent(
      `<!doctype html><body style="margin:0;font:15px sans-serif"><div class="p-bkb_preview__message" style="width:400px">${body}</div></body>`,
    );
    const live = await read();
    await page.setContent(await snapshot(page));
    return { live, replayed: await read() };
  }

  it("keeps a typeable select's input at the min-width it was given", async () => {
    // Slack's c-select_input (and our typeable fields): an <input> flex item with min-width: 0,
    // shrunk below the ~20 characters its default `size` asks for. 0px equals the input's tag
    // default outside a flex container, so the snapshot dropped it, and on replay min-width fell
    // back to auto, the input's content size: wider than the field wherever that wins.
    const { live, replayed } = await minSizes(
      `<div style="display:flex;width:120px"><input id="input" style="flex:1 1 0;min-width:0"><span style="display:block;flex:none;width:20px;height:20px"></span></div>`,
      "input",
    );
    expect(live.minWidth).toBe("0px");
    expect(replayed.minWidth).toBe("0px");
  });

  it("keeps a grid item at the min-height it was given", async () => {
    const { live, replayed } = await minSizes(
      `<div style="display:grid;grid-template-rows:20px"><div id="cell" style="min-height:0"><div style="height:40px"></div></div></div>`,
      "cell",
    );
    expect(live.minHeight).toBe("0px");
    expect(replayed.minHeight).toBe("0px");
  });

  it("leaves a flex item's min-width at auto when the page did", async () => {
    const { live, replayed } = await minSizes(
      `<div style="display:flex"><span id="item" style="display:block">Text</span></div>`,
      "item",
    );
    expect(replayed.minWidth).toBe(live.minWidth);
  });

  it("keeps an item on an implicit grid row where Slack draws it", async () => {
    // Slack's composer puts its footer on the row after the explicit grid (grid-row-start: -1).
    // The resolved track list includes that implicit row; frozen as an explicit row, it pushes
    // the footer one more row down.
    const { live, replayed } = await snapshotAndReplay(
      `<div id="grid" style="display:grid;grid-template-rows:auto auto"><div style="height:38px"></div><div style="height:38px"></div><div id="footer" style="grid-row-start:-1;height:40px"></div></div>`,
    );
    expect(replayed.footer).toEqual(live.footer);
    expect(replayed.grid).toEqual(live.grid);
  });

  // The browser indents these on the side their text starts, so right to left the default space is
  // on the right, and a page that takes it away has to have its zero written down. Slack's rich text
  // input lost it, and its Hebrew lists replayed 40px too far left.
  for (const [what, open, close] of [
    ["bulleted list", '<ul style="padding:0">', "</ul>"],
    ["numbered list", '<ol style="padding:0">', "</ol>"],
    ["description", '<dl><dd style="margin:0">', "</dd></dl>"],
  ] as const)
    it(`keeps the space a page took away from a right-to-left ${what}`, async () => {
      const { live, replayed } = await snapshotAndReplay(
        `<div dir="rtl">${open}<div id="content">שלום</div>${close}</div>`,
      );
      expect(live.content).toMatchObject({ x: 0, width: 400 });
      expect(replayed.content).toEqual(live.content);
    });

  it("keeps a right-to-left list's direction and the browser's own indent", async () => {
    const { live, replayed } = await snapshotAndReplay(
      `<ul dir="rtl"><li id="item"><span id="text">שלום</span></li></ul>`,
    );
    expect(live.item).toMatchObject({ x: 0, width: 360 });
    expect(replayed).toEqual(live);
  });

  it("keeps a left-to-right list in place after a right-to-left one of the same size", async () => {
    const { live, replayed } = await snapshotAndReplay(
      `<ul dir="rtl" style="padding:0"><li id="hebrew">שלום</li></ul><ul dir="ltr" style="padding:0"><li id="english">Hello</li></ul>`,
    );
    expect(live.english).toMatchObject({ x: 0, width: 400 });
    expect(replayed).toEqual(live);
  });

  it("keeps the direction a preview takes from the page around it", async () => {
    await page.setContent(
      `<!doctype html><body dir="rtl" style="margin:0;font:15px sans-serif"><div class="p-bkb_preview__message" style="width:400px"><div id="block" style="width:50px;height:10px"></div><ul><li id="item">שלום</li></ul></div></body>`,
    );
    const live = await boxes();
    expect(live.block).toMatchObject({ x: 350, width: 50 });
    expect(live.item).toMatchObject({ x: 0, width: 360 });
    await page.setContent(await snapshot(page));
    expect(await boxes()).toEqual(live);
  });

  // Some of the browser's own rules depend on what is around the element, so a value that equals the
  // tag's default on its own can still be lost. Each case sets the value such a rule would change.
  for (const [what, property, value, html] of [
    [
      "a bold <b> in a bold title",
      "font-weight",
      "700",
      `<div style="font-weight:700">Release <b id="own" style="font-weight:700">4.2</b></div>`,
    ],
    [
      "a bold <strong> in a bold title",
      "font-weight",
      "700",
      `<div style="font-weight:700">Release <strong id="own" style="font-weight:700">4.2</strong></div>`,
    ],
    [
      "a <b> at 900 in a bold title",
      "font-weight",
      "900",
      `<div style="font-weight:700">Release <b id="own">4.2</b></div>`,
    ],
    [
      "<code> as large as the text around it",
      "font-size",
      "16px",
      `Run <code id="own" style="font-size:16px">deploy</code>`,
    ],
    [
      "a list in a list with the outer one's marker",
      "list-style-type",
      "disc",
      `<ul><li>One<ul id="own" style="list-style-type:disc"><li>Two</li></ul></li></ul>`,
    ],
    [
      "a list in a list with a margin of its own",
      "margin-top",
      "16px",
      `<ul><li>One<ul id="own" style="margin:16px 0"><li>Two</li></ul></li></ul>`,
    ],
    [
      "a table cell on the baseline",
      "vertical-align",
      "baseline",
      `<table><tbody><tr><td id="own" style="vertical-align:baseline">1</td></tr></tbody></table>`,
    ],
    [
      "a narrow <hr> at the left",
      "margin-left",
      "0px",
      `<hr id="own" style="width:100px;margin-left:0;margin-right:0">`,
    ],
  ] as const)
    it(`keeps the ${property} of ${what}`, async () => {
      const read = () =>
        page.evaluate(
          (name) => getComputedStyle(document.getElementById("own")!).getPropertyValue(name),
          property,
        );
      await page.setContent(
        `<!doctype html><body style="margin:0;font-family:sans-serif"><div class="p-bkb_preview__message">${html}</div></body>`,
      );
      expect(await read()).toBe(value);
      await loadReference(page, await snapshot(page));
      expect(await read()).toBe(value);
    });

  // Our own rendering stands in for the Builder: real flex and grid layouts, fonts, images that
  // fail to load. Every element of the replay must land where it did live.
  for (const name of [
    "extra/modal/form",
    "extra/modal/rich-and-file",
    "catalog/card-and-carousel/card",
    "catalog/table/paginated-data-table",
    "extra/rich-text/mentions-and-styles",
  ]) {
    it(`replays ${name} with every box where it was`, async () => {
      const json = JSON.parse(await Bun.file(join(FIXTURES, `${name}.json`)).text());
      const mount = Array.isArray(json)
        ? { blocks: json }
        : json.type === "modal" || json.type === "home"
          ? { view: json }
          : json;
      const live = await harness.open(mount);
      await settle(live);
      await live.evaluate(() => {
        const root = document.getElementById("root")!;
        root.classList.add("p-bkb_preview__message");
        root.style.width = "520px";
      });
      // The new width re-measures a data table's cells, and a cell that now overflows adds its
      // Expand cell button a render later. Measured before that render, the live page had two
      // buttons fewer than the replay (118 boxes against 126) in CI.
      await settle(live);
      const before = await live.evaluate(allBoxes);
      const html = await snapshot(live);
      await live.setContent(html);
      await live.evaluate(() => document.fonts.ready.then(() => undefined));
      const after = await live.evaluate(allBoxes);
      expect(after.length).toBe(before.length);
      const moved = before.filter((box, i) => !sameBox(box, after[i]!));
      expect(moved.slice(0, 3)).toEqual([]);
    });
  }

  describe("motion", () => {
    const BUTTON = `<button id="save" style="transition:background-color 80ms cubic-bezier(.36,.19,.29,1);cursor:pointer">Save</button><p id="still">Still</p>`;

    it("records an element's transitions in the meta, not in its style", async () => {
      await page.setContent(
        `<!doctype html><body style="margin:0"><div class="p-bkb_preview__message" style="width:400px">${BUTTON}</div></body>`,
      );
      const html = await snapshot(page);
      const meta = JSON.parse(metaJson(html)!);
      const ref = html.match(/<button id="save"[^>]*data-ref="(\d+)"/)?.[1];
      expect(meta.motion[ref!]).toMatchObject({
        "transition-property": "background-color",
        "transition-duration": "0.08s",
        "transition-timing-function": "cubic-bezier(0.36, 0.19, 0.29, 1)",
        cursor: "pointer",
      });
      await page.setContent(html);
      expect(
        await page.evaluate(
          () => getComputedStyle(document.getElementById("save")!).transitionDuration,
        ),
      ).toBe("0s");
    });

    it("leaves the Builder's own block wrapper out of the motion", async () => {
      // The Builder wraps every block in a draggable wrapper with a box-shadow transition for
      // its selection highlight; it isn't part of how Slack renders the message.
      await page.setContent(
        `<!doctype html><body style="margin:0"><div class="p-bkb_preview__message" style="width:400px"><div class="dragWrapper___5blE" style="transition:box-shadow 160ms"><p>Text</p></div></div></body>`,
      );
      const html = await snapshot(page);
      const meta = JSON.parse(metaJson(html)!);
      expect(meta.motion).toEqual({});
    });

    it("finds the Builder's block chrome by its attributes now that it hashes class names", async () => {
      // Since December 2026 the Builder hashes its CSS module classes: `dragWrapper___5blE` is
      // `_5blEX`, `blockContent__I4wgf` `I4wgfj` and `blockSidebar__z8zkg`, which holds the drag
      // handle, `z8zkgf`.
      await page.setContent(
        `<!doctype html><body style="margin:0"><div class="p-bkb_preview__message" style="width:400px">` +
          `<div role="group" aria-label="Actions block, position 1 of 1" class="_5blEX E_D_Sg" draggable="true" style="transition:box-shadow 160ms">` +
          `<div class="I4wgfj" style="transition:opacity 160ms"><div class="p-bkb_preview__block"><p>Text</p></div></div>` +
          `<div class="z8zkgf"><button class="c-button-unstyled jNC8rS" aria-label="Actions block options" type="button">⋮</button></div>` +
          `</div></div></body>`,
      );
      const html = await snapshot(page);
      expect(html).not.toContain("block options");
      expect(html).toContain("<p");
      expect(JSON.parse(metaJson(html)!).motion).toEqual({});
    });

    it("reads the same motion from a reference as from the live page", async () => {
      const live = `<!doctype html><body style="margin:0"><div class="p-bkb_preview__message" style="width:400px">${BUTTON}</div></body>`;
      await page.setContent(live);
      const ours = await page.evaluate(collectTextRuns, ".p-bkb_preview__message");
      const html = await snapshot(page);
      await page.setContent(html);
      const reference = await page.evaluate(collectTextRuns, "#sbk-reference > *");
      expect(ours.map((r) => r.motion)).toEqual([
        "transition background-color 0.08s cubic-bezier(0.36, 0.19, 0.29, 1) 0s",
        "",
      ]);
      expect(reference.map((r) => r.motion)).toEqual(ours.map((r) => r.motion));
    });
  });

  describe("open states", () => {
    const metaOf = (html: string) => JSON.parse(metaJson(html)!);
    // Slack mounts menus and dialogs in a .ReactModalPortal at the end of <body>, outside the
    // preview: a select list sits under its field, a calendar may stick out to the left of the
    // preview, and a confirm dialog is centred in the window.
    const PAGE = `<!doctype html><body style="margin:0;font:15px sans-serif">
      <div style="padding:150px 0 0 200px"><div class="p-bkb_preview__message" style="width:400px;height:100px"><span id="field" style="display:block;width:190px;height:28px"></span></div></div>
      <div class="ReactModalPortal"><div class="ReactModal__Overlay c-popover" style="position:fixed;inset:0">
        <div class="ReactModal__Content" style="position:absolute;left:90px;top:174px"><div>
          <div class="c-date_picker__dropdown" style="width:349px;height:372px;background:#fff;box-shadow:0 0 0 1px rgba(29,28,29,.13)"><span id="day">28</span></div>
        </div></div>
      </div></div>
    </body>`;

    it("freezes an open popover where it was, relative to the preview, and records it", async () => {
      await page.setContent(PAGE);
      const html = await snapshot(page);
      expect(metaOf(html).layers).toEqual([
        { kind: "popover", x: -110, y: 24, width: 349, height: 372 },
      ]);
      await page.setContent(html);
      const placed = await page.evaluate(() => {
        const root = document.querySelector("#sbk-reference > *")!.getBoundingClientRect();
        const layer = document.querySelector('[data-sbk-layer="popover"] > *')!;
        const r = layer.getBoundingClientRect();
        return {
          x: r.x - root.x,
          y: r.y - root.y,
          width: r.width,
          height: r.height,
          // Nothing of the popover is cut off by the page's left edge.
          onPage: r.x >= 0,
          day: layer.textContent,
        };
      });
      expect(placed).toEqual({ x: -110, y: 24, width: 349, height: 372, onPage: true, day: "28" });
    });

    it("leaves a snapshot without an open popover as it was", async () => {
      await page.setContent(
        `<!doctype html><body style="margin:0"><div class="p-bkb_preview__message" style="width:400px"><p>Text</p></div></body>`,
      );
      const html = await snapshot(page);
      expect(metaOf(html).layers).toEqual([]);
      expect(html).not.toContain("data-sbk-layer");
      expect(html).toContain("#sbk-reference{width:400px}");
    });

    // Measured on Slack's confirm dialog in the Builder: the role sits on the modal content itself
    // (`.ReactModal__Content.c-dialog__content[role=dialog]`, in a `.c-dialog` overlay).
    it("treats modal content that is itself the dialog as a dialog", async () => {
      await page.setContent(`<!doctype html><body style="margin:0;font:15px sans-serif">
        <div class="p-bkb_preview__message" style="width:400px;height:60px"></div>
        <div class="ReactModalPortal"><div class="ReactModal__Overlay c-dialog" style="position:fixed;inset:0">
          <div role="dialog" class="ReactModal__Content c-dialog__content" style="position:absolute;left:300px;top:200px;width:520px;height:166px;background:#fff">Are you sure?</div>
        </div></div>
      </body>`);
      expect(metaOf(await snapshot(page)).layers).toMatchObject([
        { kind: "dialog", width: 520, height: 166 },
      ]);
    });

    // Measured on Slack's confirm dialog: `max-width: calc(100% - 32px)` against the window. Frozen
    // in a reference whose dialog wrapper is only as wide as the dialog, it shrank the dialog to 488.
    it("keeps a dialog's measured width when its max-width is relative to the window", async () => {
      await page.setContent(`<!doctype html><body style="margin:0;font:15px sans-serif">
        <div class="p-bkb_preview__message" style="width:400px;height:60px"></div>
        <div class="ReactModalPortal"><div class="ReactModal__Overlay c-dialog" style="position:fixed;inset:0">
          <div role="dialog" class="ReactModal__Content c-dialog__content" style="position:fixed;left:300px;top:200px;width:520px;max-width:calc(100% - 32px);height:166px;box-sizing:border-box;background:#fff">Are you sure?</div>
        </div></div>
      </body>`);
      const html = await snapshot(page);
      const replay = await browser.newPage();
      await replay.setContent(html);
      const width = await replay.evaluate(
        () =>
          document.querySelector('[data-sbk-layer="dialog"] > *')!.getBoundingClientRect().width,
      );
      await replay.close();
      expect(width).toBe(520);
    });

    it("freezes an open dialog on its own, below the preview", async () => {
      await page.setContent(`<!doctype html><body style="margin:0;font:15px sans-serif">
        <div class="p-bkb_preview__message" style="width:400px;height:60px"></div>
        <div class="ReactModalPortal"><div class="ReactModal__Overlay c-sk-overlay" style="position:fixed;inset:0;background:rgba(0,0,0,.5)">
          <div class="ReactModal__Content" style="position:absolute;left:300px;top:200px">
            <div role="alertdialog" class="c-sk-modal" style="width:520px;height:164px;background:#fff;border-radius:8px"><h1>Are you sure?</h1></div>
          </div>
        </div></div>
      </body>`);
      const html = await snapshot(page);
      expect(metaOf(html).layers).toMatchObject([{ kind: "dialog", width: 520, height: 164 }]);
      await page.setContent(html);
      const dialog = await page.evaluate(() => {
        const el = document.querySelector('[data-sbk-layer="dialog"] > *')!;
        const r = el.getBoundingClientRect();
        return { width: r.width, height: r.height, text: el.textContent };
      });
      expect(dialog).toEqual({ width: 520, height: 164, text: "Are you sure?" });
    });

    // While Slack's selection dialog asks its `confirm`, the question over it has the dialog role and
    // the dialog has none (extra/actions/multi-confirm@side-asks, 29 December 2026).
    it("freezes the whole selection dialog while it asks, not only its question", async () => {
      await page.setContent(`<!doctype html><body style="margin:0;font:15px sans-serif">
        <div class="p-bkb_preview__message" style="width:400px;height:60px"></div>
        <div class="c-sk-modal_portal"><div class="ReactModal__Overlay" style="position:fixed;inset:0">
          <div class="ReactModal__Content c-sk-modal" style="position:absolute;left:300px;top:200px;width:520px;height:228px;background:#fff">
            <h1>Pick stages</h1>
            <div role="alertdialog" class="c-modal_speed_bump" style="position:absolute;left:0;bottom:0;width:520px;height:146px">Change the stage?</div>
          </div>
        </div></div>
      </body>`);
      const html = await snapshot(page);
      expect(metaOf(html).layers).toMatchObject([{ kind: "dialog", width: 520, height: 228 }]);
      expect(html).toContain("Pick stages");
    });

    // Measured on a chart's "View as table" in Block Kit Builder: a fullscreen Slack Kit modal in
    // its own portal (.c-sk-modal_portal), not a .ReactModalPortal, sized by the window.
    it("freezes a fullscreen modal, with the window it was sized by", async () => {
      await page.setViewportSize({ width: 900, height: 600 });
      await page.setContent(`<!doctype html><body style="margin:0;font:15px sans-serif">
        <div class="p-bkb_preview__message" style="width:400px;height:60px"></div>
        <div class="c-sk-modal_portal"><div class="ReactModal__Overlay c-sk-overlay" style="position:fixed;inset:0">
          <div role="dialog" class="ReactModal__Content c-sk-modal c-sk-modal--fullscreen" style="position:fixed;left:28px;top:28px;width:calc(100% - 56px);height:calc(100% - 56px);background:#fff">Twelve series</div>
        </div></div>
      </body>`);
      const meta = metaOf(await snapshot(page));
      await page.setViewportSize({ width: 1280, height: 720 });
      expect(meta.layers).toMatchObject([
        { kind: "dialog", width: 844, height: 544, fullscreen: true },
      ]);
      expect(meta.window).toEqual({ width: 900, height: 600 });
    });

    // Block Kit Builder (`contexts/multi_static_select/accessory@open-pick-option-1`): a section
    // accessory's selection dialog is centred in the window, so its top falls on a quarter pixel
    // set by the window's height, and a list Slack opens over it is placed on a whole pixel.
    it("records the window a centred dialog was placed in", async () => {
      await page.setViewportSize({ width: 901, height: 701 });
      await page.setContent(`<!doctype html><body style="margin:0;font:15px sans-serif">
        <div class="p-bkb_preview__message" style="width:400px;height:60px"></div>
        <div class="ReactModalPortal"><div class="ReactModal__Overlay" style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center">
          <div role="dialog" class="ReactModal__Content c-dialog__content" style="width:520px;height:211.5px;background:#fff">Select items</div>
        </div></div>
      </body>`);
      const meta = metaOf(await snapshot(page));
      await page.setViewportSize({ width: 1280, height: 720 });
      expect(meta.window).toEqual({ width: 901, height: 701 });
    });

    it("records the Builder's theme in the meta", async () => {
      for (const theme of ["light", "dark"] as const) {
        await page.setContent(
          `<!doctype html><html class="sk-client-theme--${theme}"><body style="margin:0"><div class="p-bkb_preview__message" style="width:400px"><p>Text</p></div></body></html>`,
        );
        expect(metaOf(await snapshot(page)).theme).toBe(theme);
      }
    });

    // Measured in the Builder's dark theme: the preview and .p-bkb_preview__content are transparent,
    // and the message card around them carries the background (rgb(26, 29, 33)).
    it("takes the page background from the nearest ancestor that has one", async () => {
      await page.setContent(
        `<!doctype html><html><body style="margin:0;background:rgb(13, 15, 14)"><div style="background:rgb(26, 29, 33)"><div class="p-bkb_preview__message" style="width:400px;color:#d1d2d3"><div class="p-bkb_preview__content"><p>Text</p></div></div></div></body></html>`,
      );
      expect(await snapshot(page)).toContain(
        "html,body{margin:0;padding:0;background:rgb(26, 29, 33)}",
      );
    });

    // Measured in the Builder: after its theme toggle is used, the html class can be missing, while
    // the toggle's label always names the theme it switches to.
    it("reads the Builder's theme from its toggle when the html class is missing", async () => {
      for (const [label, theme] of [
        ["Switch to light mode", "dark"],
        ["Switch to dark mode", "light"],
      ] as const) {
        await page.setContent(
          `<!doctype html><html><body style="margin:0"><button aria-label="${label}"></button><div class="p-bkb_preview__message" style="width:400px"><p>Text</p></div></body></html>`,
        );
        expect(metaOf(await snapshot(page)).theme).toBe(theme);
      }
    });
  });

  it("leaves a sideways-scrolling box's height to its content, and keeps one the page sets", async () => {
    // A code block's scroll box: under classic scrollbars its horizontal scrollbar adds to its
    // height. Frozen at the overlay-scrollbar height it was captured at, the replay drew a
    // vertical scrollbar beside the code instead (catalog/rich-text/preformatted@mobile).
    const wide = `<div style="width:600px;height:40px"></div>`;
    await page.setContent(
      `<!doctype html><body style="margin:0"><div class="p-bkb_preview__message" style="width:400px"><div id="auto" style="overflow-x:auto">${wide}</div><div id="fixed" style="overflow-x:auto;height:60px">${wide}</div></div></body>`,
    );
    const html = await snapshot(page);
    const style = (id: string) =>
      new RegExp(`id="${id}"[^>]*style="([^"]*)"`).exec(html)?.[1] ??
      new RegExp(`style="([^"]*)"[^>]*id="${id}"`).exec(html)?.[1] ??
      "";
    expect(style("auto")).not.toMatch(/(^|;)height:/);
    expect(style("fixed")).toMatch(/(^|;)height:60px/);
  });

  it("lists Slack's font files in one order, and the italic ones only where text is italic", async () => {
    const faces = async (body: string, files: string[]) => {
      await page.setContent(
        `<!doctype html><body><div class="p-bkb_preview__message" style="width:400px">${body}</div></body>`,
      );
      await page.evaluate((names) => Object.assign(window, { sbkResources: names }), files);
      const html = await snapshot(page);
      return [...html.matchAll(/src: url\("https:\/\/fonts\.test\/([\w-]+)\.woff2/g)].map(
        (m) => m[1],
      );
    };
    const files = ["RobotoMono-Regular", "lato-italic-bold-1", "lato-bold-1", "lato-italic-1"];
    const loaded = [...files, "lato-regular-1", "lato-bold-1"].map(
      (f) => `https://fonts.test/${f}.woff2`,
    );
    const upright = ["lato-regular-1", "lato-bold-1", "RobotoMono-Regular"];
    expect(await faces("<p>Text</p>", loaded)).toEqual(upright);
    expect(await faces("<p>Text</p>", loaded.toReversed())).toEqual(upright);
    expect(await faces("<p>Some <i>text</i></p>", loaded)).toEqual([
      "lato-regular-1",
      "lato-bold-1",
      "lato-italic-1",
      "lato-italic-bold-1",
      "RobotoMono-Regular",
    ]);
  });

  it("keeps a size the page sets explicitly", async () => {
    const { live, replayed } = await snapshotAndReplay(
      `<div id="fixed" style="width:123.5px;height:45px"></div><div id="track" style="display:grid;grid-template-columns:100px 1fr"><div id="cell" style="height:20px"></div></div>`,
    );
    expect(replayed.fixed).toEqual(live.fixed);
    expect(replayed.cell).toEqual(live.cell);
  });
});
