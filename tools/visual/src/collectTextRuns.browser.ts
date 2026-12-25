// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// What the text-run check reads from a laid-out page.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { PNG } from "pngjs";
import { collectTextRuns } from "./collectTextRuns";
import { compareTextRuns } from "./textRuns";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});
afterAll(() => browser.close());

async function runs(body: string) {
  await page.setContent(
    `<body style="margin:0;font:15px sans-serif"><div id="root">${body}</div></body>`,
  );
  return page.evaluate(collectTextRuns, "#root");
}

describe("collectTextRuns", () => {
  it("reads every root the selector matches, positioned relative to the first", async () => {
    // An open menu is portalled away from the message; its text counts too, where it sits
    // relative to the message.
    await page.setContent(
      `<body style="margin:0;font:15px sans-serif"><div id="root" style="margin:40px 0 0 100px"><p style="margin:0">Field</p></div><div class="layer" style="position:absolute;left:30px;top:80px">Option</div></body>`,
    );
    const found = await page.evaluate(collectTextRuns, "#root, .layer");
    expect(found.map((r) => [r.text, r.x, r.y])).toEqual([
      ["Field", 0, 0],
      ["Option", -70, 40],
    ]);
  });

  it("reads which links show their address on hover, in Slack's markup and in ours", async () => {
    const found = await runs(
      `<p><span data-qa="mrkdwn-link-url-hover-card"><a href="#a">Slack's link</a></span></p>
       <p><span class="sbk-link-hover"><a href="#b"><b>Our link</b></a></span></p>
       <p><a href="#c">Without a card</a></p>`,
    );
    expect(found.map((r) => [r.text, r.linkCard])).toEqual([
      ["Slack's link", true],
      ["Our link", true],
      ["Without a card", false],
    ]);
  });

  // Slack shows some values in an <input> (the datetime picker's "January 1st, 2026") where we
  // draw text, and the other way round; both read as the same run, where the text paints.
  it("reads an input's value as a run, where the same text in the same box would sit", async () => {
    const box =
      "box-sizing:border-box;width:300px;height:36px;padding:0 8px;border:1px solid #888;font:15px sans-serif";
    const [fromInput] = await runs(`<input value="January 1st, 2026" style="${box}">`);
    const [fromText] = await runs(
      `<div style="${box};display:flex;align-items:center">January 1st, 2026</div>`,
    );
    expect(fromInput?.text).toBe("January 1st, 2026");
    const near = (a = 0, b = 0) => Math.abs(a - b) <= 0.5;
    expect([
      near(fromInput?.x, fromText?.x),
      near(fromInput?.y, fromText?.y),
      near(fromInput?.width, fromText?.width),
    ]).toEqual([true, true, true]);
  });

  // An <input> never wraps its value or placeholder, whatever its white-space: Slack's select
  // input sets nowrap and ours doesn't, and both paint one line clipped at the field's edge
  // (extra/fidelity/channels-select/long-content).
  it("reads a long placeholder in a narrow input as one line, whatever the input's white-space", async () => {
    const text = "A sentence long enough to run well past the edge of a narrow field";
    const box =
      "box-sizing:border-box;width:120px;height:28px;padding:4px 8px;font:13px sans-serif";
    const [nowrap] = await runs(`<input placeholder="${text}" style="${box};white-space:nowrap">`);
    const [normal] = await runs(`<input placeholder="${text}" style="${box};white-space:normal">`);
    const [line] = await runs(
      `<span style="font:13px sans-serif;white-space:nowrap">${text}</span>`,
    );
    expect(normal?.y).toBe(nowrap?.y);
    expect(normal?.width).toBe(nowrap?.width);
    expect(Math.abs((normal?.width ?? 0) - (line?.width ?? 0))).toBeLessThan(0.5);
  });

  // A character the first font lacks, as an emoji is, from a font with a taller or deeper line. The
  // painted rows of pixels are the truth: Slack's fields have `line-height: normal` and ours a fixed
  // one, and Chromium paints them alike (extra/modal/emoji-length@typed).
  describe("a character from a fallback font in an input", () => {
    const FONT = readFileSync(
      join(import.meta.dir, "../../../packages/block-kit/fonts/block-kit-text-latin-regular.woff2"),
    ).toString("base64");
    const face = (name: string, rest: string) =>
      `@font-face{font-family:${name};src:url(data:font/woff2;base64,${FONT});${rest}}`;
    const SHEET = `<style>${face("Main", "")}${face("Tall", "unicode-range:U+48;ascent-override:120%;descent-override:20%")}${face("Deep", "unicode-range:U+48;ascent-override:90%;descent-override:60%")}
      input{position:absolute;left:0;top:20px;box-sizing:border-box;width:100px;height:36px;margin:0;padding:4px 12px;border:0;outline:0;background:none;color:#000;font-size:15px}
      input::placeholder{color:#000;opacity:1}</style>`;

    /** Where the run says the text is, and the first row of pixels the page paints it on. */
    const measure = async (attribute: string, style: string) => {
      await page.setContent(
        `${SHEET}<body style="margin:0;background:#fff"><div id="root"><input ${attribute}="H" style="${style}"></div></body>`,
      );
      await page.evaluate(async () => {
        await Promise.all([...document.fonts].map((font) => font.load()));
      });
      const [run] = await page.evaluate(collectTextRuns, "#root");
      const { data, width } = PNG.sync.read(
        await page.screenshot({ clip: { x: 0, y: 0, width: 100, height: 80 } }),
      );
      const dark = data.findIndex((value, i) => i % 4 === 0 && value < 120);
      return { y: run?.y ?? Number.NaN, painted: Math.floor(dark / 4 / width) };
    };

    for (const attribute of ["value", "placeholder"]) {
      for (const font of ["Tall", "Deep"]) {
        it(`reads the ${attribute} where it's painted, whatever the line height (${font})`, async () => {
          const plain = await measure(attribute, "font-family:Main");
          for (const lineHeight of ["normal", "18px", "22.5px", "40px"]) {
            const found = await measure(
              attribute,
              `font-family:Missing,${font},Main;line-height:${lineHeight}`,
            );
            const moved = found.painted - plain.painted;
            expect(Math.abs(found.y - plain.y - moved)).toBeLessThanOrEqual(0.5);
          }
        });
      }
    }

    // Half a pixel counts as equal, but the browser paints text on whole pixels, so it can be one.
    it.each([
      ["another field", '<input value="H" style="top:20.5px;font-family:Main">'],
      [
        "plain text",
        '<div style="position:absolute;left:0;top:20.5px;height:36px;padding-left:12px;display:flex;align-items:center;font:15px Main">H</div>',
      ],
    ])("reports a value half a pixel from %s and painted a pixel from it", async (_, other) => {
      const sides = [];
      for (const html of ['<input value="H" style="font-family:Main">', other]) {
        await page.setContent(
          `${SHEET}<body style="margin:0;background:#fff"><div id="root">${html}</div></body>`,
        );
        await page.evaluate(() => Promise.all([...document.fonts].map((font) => font.load())));
        const { data, width } = PNG.sync.read(
          await page.screenshot({ clip: { x: 0, y: 0, width: 100, height: 80 } }),
        );
        const dark = data.findIndex((value, i) => i % 4 === 0 && value < 120);
        sides.push({
          runs: await page.evaluate(collectTextRuns, "#root"),
          painted: Math.floor(dark / 4 / width),
        });
      }
      const [slack, ours] = sides as [(typeof sides)[0], (typeof sides)[0]];
      expect(ours.painted - slack.painted).toBe(1);
      expect(ours.runs[0]!.y - slack.runs[0]!.y).toBe(0.5);
      expect(compareTextRuns(slack.runs, ours.runs).findings).toEqual(["y|H|0"]);
    });

    // Chromium puts what has a transform on a whole pixel and then moves it, so half a pixel says
    // nothing there: the Clear button beside a data table's filter
    // (catalog/table/basic-data-table@filter-match).
    it.each(["transform:translateY(-50%)", "translate:0 -50%"])(
      "doesn't take text moved by %s for painted elsewhere",
      async (moved) => {
        const sides = [];
        for (const lineHeight of ["16.25px", "18px"]) {
          await page.setContent(
            `${SHEET}<body style="margin:0;background:#fff"><div id="root"><div style="position:absolute;top:29.5px"><button style="position:absolute;top:14px;border:0;padding:0;background:none;color:#000;font:15px/${lineHeight} Main;${moved}">H</button></div></div></body>`,
          );
          await page.evaluate(() => Promise.all([...document.fonts].map((font) => font.load())));
          const { data, width } = PNG.sync.read(
            await page.screenshot({ clip: { x: 0, y: 0, width: 100, height: 80 } }),
          );
          const dark = data.findIndex((value, i) => i % 4 === 0 && value < 120);
          sides.push({
            runs: await page.evaluate(collectTextRuns, "#root"),
            painted: Math.floor(dark / 4 / width),
          });
        }
        const [slack, ours] = sides as [(typeof sides)[0], (typeof sides)[0]];
        expect(ours.painted).toBe(slack.painted);
        expect(Math.round(ours.runs[0]!.y)).not.toBe(Math.round(slack.runs[0]!.y));
        expect(compareTextRuns(slack.runs, ours.runs).findings).toEqual([]);
      },
    );

    // The same text a quarter of a pixel lower, in a box at a quarter: 0.25 rounds down, 0.5 up.
    const quarterLower = async (html: (inner: number) => string, from = 10) => {
      const sides = [];
      for (const inner of [from, from + 0.25]) {
        await page.setContent(
          `${SHEET}<style>@keyframes grow{from{transform:scale(0.95)}to{transform:none}}</style><body style="margin:0;background:#fff"><div id="root">${html(inner)}</div></body>`,
        );
        await page.evaluate(async () => {
          await Promise.all([...document.fonts].map((font) => font.load()));
          await Promise.all(document.getAnimations().map((animation) => animation.finished));
        });
        const { data, width } = PNG.sync.read(
          await page.screenshot({ clip: { x: 0, y: 0, width: 100, height: 80 } }),
        );
        const dark = data.findIndex((value, i) => i % 4 === 0 && value < 120);
        sides.push({
          runs: await page.evaluate(collectTextRuns, "#root"),
          painted: Math.floor(dark / 4 / width),
        });
      }
      const [slack, ours] = sides as [(typeof sides)[0], (typeof sides)[0]];
      return {
        rounded: Math.round(ours.runs[0]!.y) - Math.round(slack.runs[0]!.y),
        painted: ours.painted - slack.painted,
        findings: compareTextRuns(slack.runs, ours.runs).findings,
      };
    };
    const inBox = (style: string) => (inner: number) =>
      `<div style="position:absolute;top:29.25px;width:50px;height:40px;${style}"><div style="position:absolute;top:${inner}px;font:15px/18px Main">H</div></div>`;

    // The cards of a carousel move sideways.
    it.each([
      "transform:translateX(5.5px)",
      "transform:translateY(0)",
      "transform:translateY(-3px)",
      "translate:0",
      "translate:5.5px 3px",
      "scale:1",
      "rotate:0deg",
      "animation:grow 1ms",
      "contain:layout",
      "contain:size",
    ])("sees text painted a pixel lower in a box with %s", async (style) => {
      expect(await quarterLower(inBox(style))).toEqual({
        rounded: 1,
        painted: 1,
        findings: ["y|H|0"],
      });
    });

    it.each([
      "will-change:transform",
      "will-change:scale",
      "will-change:rotate",
      "animation:grow 1ms forwards",
      "contain:paint",
      "contain:content",
      "contain:strict",
      "content-visibility:auto",
    ])("doesn't take text in a box with %s for painted lower", async (style) => {
      expect(await quarterLower(inBox(style))).toEqual({
        rounded: 1,
        painted: 0,
        findings: [],
      });
    });

    const label = (at: string) => `<text ${at} style="font:15px Main">H</text>`;

    // A chart's label: the <svg> goes on a whole pixel, then the text at its place in it.
    describe.each([
      ["placed by y", (inner: number) => label(`y="${inner + 10}"`)],
      ["moved to its place", (inner: number) => label(`y="10" transform="translate(0 ${inner})"`)],
      [
        "in an <svg> of its own",
        (inner: number) => `<svg y="${inner}" overflow="visible">${label('y="10"')}</svg>`,
      ],
    ])("in an <svg>, text %s", (_, drawn) => {
      const svg = (inner: number) =>
        `<svg style="position:absolute;top:29.25px" width="50" height="40">${drawn(inner)}</svg>`;

      it("isn't taken for painted lower where only its rounded place is", async () => {
        expect(await quarterLower(svg)).toEqual({ rounded: 1, painted: 0, findings: [] });
      });

      it("is seen where it is painted lower", async () => {
        expect(await quarterLower(svg, 10.25)).toEqual({
          rounded: 0,
          painted: 1,
          findings: ["y|H|0"],
        });
      });
    });

    // From places where rounding as for a label that is only moved sees a pixel that isn't there.
    it.each([
      // One number of the matrix each.
      [
        "a wider label",
        "top:29px",
        'transform="translate(5 20.5) scale(1.25 1)"',
        'transform="translate(5 20.75) scale(1.25 1)"',
      ],
      [
        "a taller label",
        "top:29px",
        'transform="translate(5 20.0625) scale(1 1.25)"',
        'transform="translate(5 20.3125) scale(1 1.25)"',
      ],
      [
        "a label skewed down",
        "top:29px",
        'transform="translate(5 20.1875) skewY(8)"',
        'transform="translate(5 20.4375) skewY(8)"',
      ],
      [
        "a label skewed sideways",
        "top:29px",
        'transform="translate(5 20) skewX(-20)"',
        'transform="translate(5 20.25) skewX(-20)"',
      ],
      [
        "a label in an <svg> moved by part of a pixel",
        "top:29px;transform:translateY(0.25px)",
        'y="20.25"',
        'y="20.5"',
      ],
    ])("doesn't take %s for painted lower", async (_, svg, slack, ours) => {
      const html = (inner: number) =>
        `<svg style="position:absolute;overflow:visible;${svg}" width="50" height="40">${label(inner === 10 ? slack : ours)}</svg>`;
      expect(await quarterLower(html)).toMatchObject({ painted: 0, findings: [] });
    });

    it("still reads a field that stands a pixel lower as a pixel lower", async () => {
      const style = "font-family:Missing,Tall,Main;line-height:18px";
      const at = await measure("value", style);
      const lower = await measure("value", `${style};padding-top:6px`);
      expect([lower.y - at.y, lower.painted - at.painted]).toEqual([1, 1]);
    });
  });

  // Only an <input> is forced onto one line: a textarea's text wraps inside its box.
  it("wraps a long value in a narrow textarea", async () => {
    const text = "A sentence long enough to run well past the edge of a narrow field";
    const [area] = await runs(
      `<textarea style="box-sizing:border-box;width:120px;height:80px;padding:4px 8px;font:13px sans-serif">${text}</textarea>`,
    );
    expect(area?.width ?? 0).toBeLessThan(120);
  });

  it("keeps a field's value in document order among the text runs", async () => {
    const found = await runs('<p>Before</p><input value="Middle"><p>After</p>');
    expect(found.map((r) => r.text)).toEqual(["Before", "Middle", "After"]);
  });

  // Slack's empty date field is an <input> with a placeholder where we draw a span: both read as
  // the same run, in the placeholder's own colour.
  it("reads an empty input's placeholder as a run, in its placeholder colour", async () => {
    await page.setContent(
      `<style>input::placeholder{color:rgb(97, 96, 97)}</style><body style="margin:0;font:15px sans-serif"><div id="root"><input value="" placeholder="Select a date" style="color:rgb(29, 28, 29)"></div></body>`,
    );
    const found = await page.evaluate(collectTextRuns, "#root");
    expect(found.map((r) => [r.text, r.color])).toEqual([["Select a date", "rgb(97, 96, 97)"]]);
  });

  /** What the check says about two versions of one field on a blue page. */
  const differences = async (slack: string, ours: string) => {
    const read = (field: string) =>
      runs(`<div style="background:rgb(0, 0, 200);padding:8px">${field}</div>`);
    return compareTextRuns(await read(slack), await read(ours)).findings;
  };

  it("sees an opacity on a field without a background of its own, or on what it's in", async () => {
    const field = (style: string) =>
      `<input value="Monday" style="background:transparent;color:rgb(29, 28, 29);${style}">`;
    expect(await differences(field(""), field("opacity:0.9"))).toEqual(["color|Monday|0"]);
    expect(await differences(field(""), `<div style="opacity:0.9">${field("")}</div>`)).toEqual([
      "color|Monday|0",
    ]);
    expect(await differences(field(""), field(""))).toEqual([]);
  });

  it.each([
    ["a larger font", "font-size:17px", ["width|Pick a day|0", "font-size|Pick a day|0"]],
    ["another weight", "font-weight:700", ["font-weight|Pick a day|0"]],
    ["another place", "transform:translate(2px, 3px)", ["x|Pick a day|0", "y|Pick a day|0"]],
    ["another fill", "-webkit-text-fill-color:rgb(200, 0, 0)", ["color|Pick a day|0"]],
    ["an opacity", "opacity:0.5", ["color|Pick a day|0"]],
  ])("sees what ::placeholder does: %s", async (_, style, findings) => {
    const field = (more: string) =>
      `<style>input::placeholder{color:rgb(97, 96, 97);opacity:1;${more}}</style><input placeholder="Pick a day" style="font:15px sans-serif;height:36px">`;
    expect(await differences(field(""), field(style))).toEqual(expect.arrayContaining(findings));
    expect(await differences(field(style), field(style))).toEqual([]);
  });

  it("reads the fill a value is painted in, not the color under it", async () => {
    const field = (style: string) =>
      `<input value="Monday" style="color:rgb(29, 28, 29);${style}">`;
    expect(await differences(field(""), field("-webkit-text-fill-color:rgb(200, 0, 0)"))).toEqual([
      "color|Monday|0",
    ]);
  });

  it("reads the fill of plain text as it reads a field's", async () => {
    const style =
      "color:rgb(29, 28, 29);-webkit-text-fill-color:rgb(200, 0, 0);font:15px sans-serif";
    const [field] = await runs(`<input value="Monday" style="${style}">`);
    const [text] = await runs(`<span style="${style}">Monday</span>`);
    expect([field?.color, text?.color]).toEqual(["rgb(200, 0, 0)", "rgb(200, 0, 0)"]);
  });

  // Half of #1d1c1d on half of #dddddd over white: the browser paints the letters rgb(142, 142, 142).
  it("fades a background along with the text on it", async () => {
    for (const [open, close] of [
      ["<span", ">Monday</span>"],
      ["<input", ' value="Monday">'],
    ]) {
      const drawn = (style: string) =>
        runs(`${open} style="border:0;font:15px sans-serif;${style}"${close}`);
      const faded = await drawn("color:rgb(29, 28, 29);background:rgb(221, 221, 221);opacity:0.5");
      const findings = async (color: string) =>
        compareTextRuns(faded, await drawn(`color:${color}`)).findings;
      expect(await findings("rgb(142, 142, 142)")).toEqual([]);
      expect(await findings("rgb(125, 125, 125)")).toEqual(["color|Monday|0"]);
    }
  });

  it("marks a placeholder's colour unknown in a reference that didn't record it", async () => {
    const field = '<input data-ref="2" value="" placeholder="Select a date">';
    const meta = '<script type="application/json" id="sbk-reference-meta">{"width":400}</script>';
    await page.setContent(`${meta}<div id="root">${field}</div>`);
    const [unrecorded] = await page.evaluate(collectTextRuns, "#root");
    await page.setContent(
      `<style>[data-ref="2"]::placeholder{color:rgb(94, 93, 96)}</style>${meta}<div id="root">${field}</div>`,
    );
    const [recorded] = await page.evaluate(collectTextRuns, "#root");
    expect([unrecorded?.colorUnknown, recorded?.colorUnknown, recorded?.color]).toEqual([
      true,
      undefined,
      "rgb(94, 93, 96)",
    ]);
  });

  it("reads only the value of an input that has one, not its placeholder", async () => {
    const found = await runs('<input value="Monday" placeholder="Select a date">');
    expect(found.map((r) => r.text)).toEqual(["Monday"]);
  });

  it("reads nothing from a field whose value isn't a string", async () => {
    await page.setContent(`<body><div id="root"><input id="field"><p>After</p></div></body>`);
    await page.evaluate(() =>
      Object.defineProperty(document.getElementById("field"), "value", { get: () => undefined }),
    );
    const found = await page.evaluate(collectTextRuns, "#root");
    expect(found.map((r) => r.text)).toEqual(["After"]);
  });

  // A typeable select keeps its value in the input but paints it in a layer over the field, with
  // the input's own text transparent (Slack's c-select_input__content, our *__content): only the
  // layer counts.
  it("reads nothing from an input whose text is transparent", async () => {
    expect(await runs('<input value="1:37 PM" style="color:rgba(29, 28, 29, 0)">')).toEqual([]);
  });

  it("positions a run relative to the root and reads its font", async () => {
    const [run] = await runs(
      '<p style="margin:0;padding:8px 12px;font-size:13px;font-weight:700;font-style:italic">Hint</p>',
    );
    expect(run).toMatchObject({
      text: "Hint",
      x: 12,
      y: 8,
      fontSize: 13,
      fontWeight: 700,
      fontStyle: "italic",
    });
  });

  it("multiplies opacity down the tree", async () => {
    const [run] = await runs(
      '<div style="opacity:0.5"><span style="opacity:0.5;color:rgb(29, 28, 29)">Faded</span></div>',
    );
    expect(run?.opacity).toBe(0.25);
  });

  it("composites the backgrounds behind a run over the white page", async () => {
    const [run] = await runs(
      '<div style="background:rgb(0, 0, 0)"><span style="background:rgba(255, 255, 255, 0.5)">On grey</span></div>',
    );
    expect(run?.background).toBe("rgb(128, 128, 128)");
  });

  it("measures a run from its first visible character to its last, not its spaces", async () => {
    // Slack's dispatch hint is `<i>icon</i> Press…` (the space in the text node); React renders
    // `<i>icon</i>{" "}Press…` as a separate space node. The glyphs sit in the same place.
    const icon = '<i style="display:inline-block;width:13px"></i>';
    const [inNode] = await runs(`${icon}<span> Press enter </span>`);
    const [separate] = await runs(`${icon} <span>Press enter</span> `);
    // Shaping across separate nodes can land on a neighbouring 1/64px layout unit.
    expect(inNode?.x).toBeCloseTo(separate?.x ?? Number.NaN, 1);
    expect(inNode?.width).toBeCloseTo(separate?.width ?? Number.NaN, 1);
  });

  it("skips whitespace, hidden and collapsed text", async () => {
    const result = await runs(
      '<span> </span><span style="visibility:hidden">Hidden</span><span style="display:none">Gone</span><span>Shown</span>',
    );
    expect(result.map((r) => r.text)).toEqual(["Shown"]);
  });

  // A time list scrolls its options in a box with overflow: auto; the ones scrolled out of it
  // aren't on screen, and where each side happens to scroll says nothing about how they render.
  it("skips text an overflow ancestor scrolls out of view", async () => {
    const options = Array.from(
      { length: 10 },
      (_, i) => `<div style="height:20px">Option ${i}</div>`,
    );
    await page.setContent(
      `<body style="margin:0;font:15px sans-serif"><div id="root"><div id="list" style="height:50px;overflow:auto">${options.join("")}</div></div></body>`,
    );
    await page.evaluate(() => {
      document.getElementById("list")!.scrollTop = 70;
    });
    const found = await page.evaluate(collectTextRuns, "#root");
    // 70px down a 50px window: options 4 and 5 fit, 3 is cut by the top edge and still shows.
    expect(found.map((r) => r.text)).toEqual(["Option 3", "Option 4", "Option 5"]);
  });

  it("skips text clipped by an overflow: hidden ancestor, in either direction", async () => {
    const result = await runs(
      '<div style="height:20px;overflow:hidden"><p style="margin:0">Shown</p><p style="margin:40px 0 0">Below</p></div>' +
        '<div style="width:100px;overflow-x:hidden;white-space:nowrap"><span>Left</span><span style="margin-left:200px">Right</span></div>',
    );
    expect(result.map((r) => r.text)).toEqual(["Shown", "Left"]);
  });

  it("keeps text that overflows a box with overflow: visible", async () => {
    const result = await runs(
      '<div style="height:20px"><p style="margin:0">Shown</p><p style="margin:40px 0 0">Below</p></div>',
    );
    expect(result.map((r) => r.text)).toEqual(["Shown", "Below"]);
  });

  it("skips an input value its overflow ancestor clips", async () => {
    const result = await runs(
      '<div style="height:20px;overflow:hidden"><p style="margin:0">Shown</p><input value="Hidden value" style="margin-top:40px"></div>',
    );
    expect(result.map((r) => r.text)).toEqual(["Shown"]);
  });

  // Screen-reader-only text (our .sbk-visually-hidden: a task's ", in progress", a field's
  // "N characters remaining") isn't on screen, whichever way it's hidden.
  it("skips visually hidden text, on its own element or an ancestor", async () => {
    const result = await runs(
      '<span style="position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">, in progress</span>' +
        '<span style="position:absolute;clip:rect(0px, 0px, 0px, 0px)">Clipped</span>' +
        '<div style="width:1px;height:1px;overflow:hidden"><span>Tiny box</span></div>' +
        '<div style="clip-path:inset(50%)"><span>Nested</span></div>' +
        "<p>Shown</p>",
    );
    expect(result.map((r) => r.text)).toEqual(["Shown"]);
  });

  // The Builder keeps a "Markdown" label over the preview at opacity 0.
  it("skips text whose opacity multiplies to 0", async () => {
    const result = await runs(
      '<div style="opacity:0"><span style="opacity:1">Markdown</span></div><p>Shown</p>',
    );
    expect(result.map((r) => r.text)).toEqual(["Shown"]);
  });

  // React can emit " · colour " and "#1264A3" as two text nodes of one element; Slack one.
  it("reads adjacent text nodes of one element as one run", async () => {
    await page.setContent(
      `<body style="margin:0;font:15px sans-serif"><div id="root"><span id="s"></span><span>Next</span></div></body>`,
    );
    await page.evaluate(() => {
      document.getElementById("s")?.append("Colour ", "#1264A3");
    });
    const found = await page.evaluate(collectTextRuns, "#root");
    expect(found.map((r) => r.text)).toEqual(["Colour #1264A3", "Next"]);
  });

  // Widths in `ch` of a monospace font wrap at the same words whichever font the system has.
  it("reads wrapped text as one run per line", async () => {
    const result = await runs(
      '<p style="margin:0;width:12ch;font:15px/20px monospace">alpha beta gamma delta</p>',
    );
    expect(result.map((r) => [r.text, r.x])).toEqual([
      ["alpha beta", 0],
      ["gamma delta", 0],
    ]);
    expect((result[1]?.y ?? 0) - (result[0]?.y ?? 0)).toBe(20);
  });

  // A data table cell clamps its text to one line; the lines it cuts off aren't on screen.
  it("drops the lines an overflow ancestor clips off wrapped text", async () => {
    const result = await runs(
      '<div style="width:12ch;height:20px;overflow:hidden;font:15px/20px monospace">alpha beta gamma delta</div>',
    );
    expect(result.map((r) => r.text)).toEqual(["alpha beta"]);
  });

  // We render a code block's lines as a <pre> with newlines, Slack with <br>.
  it("reads a <pre>'s lines as it reads lines broken by <br>", async () => {
    const pre = await runs('<pre style="margin:0;font:15px/20px monospace">one\ntwo</pre>');
    const br = await runs(
      '<div style="margin:0;font:15px/20px monospace;white-space:pre-wrap">one<br>two</div>',
    );
    expect(pre.map((r) => r.text)).toEqual(["one", "two"]);
    expect(pre.map((r) => [r.text, r.x, r.y, r.width])).toEqual(
      br.map((r) => [r.text, r.x, r.y, r.width]),
    );
  });

  it("reads the motion of the nearest element that transitions or animates", async () => {
    const [inButton, outside] = await runs(
      '<button style="transition:opacity 150ms ease-out 20ms"><span>Go</span></button><p>Still</p>',
    );
    expect(inButton?.motion).toBe("transition opacity 0.15s ease-out 0.02s");
    expect(outside?.motion).toBe("");
  });

  it("leaves motion unknown on a reference captured before snapshots recorded it", async () => {
    await page.setContent(
      `<script type="application/json" id="sbk-reference-meta">{"width":400}</script><div id="root"><button data-ref="1">Go</button></div>`,
    );
    const [run] = await page.evaluate(collectTextRuns, "#root");
    expect(run?.motion).toBeUndefined();
  });
});
