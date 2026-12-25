// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// The system emoji's width and height on Linux, in a page and in the whole of compare.ts. A Mac has another
// emoji font and gets no rule, so these run on Linux only, in the Playwright image.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Browser, chromium } from "playwright";
import type { Compared } from "./baseline";
import { emojiWidth, useSelectorEmoji } from "./emojiWidth";
import { launchOptions } from "./launch";
import { loadReference } from "./loadReference";
import { FIXTURES, ROOT } from "./paths";
import { readReference, writeReference } from "./referenceFile";

setDefaultTimeout(60_000);

const onLinux = describe.skipIf(process.platform !== "linux");

onLinux("emojiWidth", () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch(launchOptions());
  });
  afterAll(() => browser.close());

  /** Slack's own face of the family the rule joins, as every reference has it. */
  const SLACK_LOGO = `@font-face { font-family: appleLogo; src: local("Lucida Grande"); unicode-range: U+F8FF; }`;

  /** How wide each text is at 20px, without the rule and with it. */
  async function widths(texts: string[], style = "") {
    const page = await browser.newPage();
    const spans = texts.map((text) => `<span>${text}</span><br>`).join("");
    await page.setContent(
      `<!doctype html><meta charset="utf-8"><style>${SLACK_LOGO} span { font: 20px appleLogo, sans-serif; ${style} }</style>${spans}`,
    );
    const measure = () =>
      page.$$eval("span", (all) => all.map((span) => span.getBoundingClientRect().width));
    const without = await measure();
    await page.addStyleTag({ content: await emojiWidth("linux") });
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    const adjusted = await measure();
    await page.close();
    return { without, adjusted };
  }

  it("makes an emoji as wide as the font size, in regular and in bold text", async () => {
    const emoji = ["✅", "🚀", "✅️"];
    expect((await widths(emoji)).adjusted).toEqual([20, 20, 20]);
    expect((await widths(emoji, "font-weight: 700")).adjusted).toEqual([20, 20, 20]);
  });

  it("keeps an emoji made of several characters one emoji", async () => {
    const { adjusted } = await widths(["👩‍💻", "👍🏽", "🇳🇱", "🏴󠁧󠁢󠁥󠁮󠁧󠁿"]);
    expect(adjusted).toEqual([20, 20, 20, 20]);
  });

  it("leaves text and the characters that are text by default as wide as they were", async () => {
    // The last two are joined with another emoji and with a skin tone.
    const { without, adjusted } = await widths([
      "Healthy 100%",
      "⚠️",
      "⚠",
      "❤",
      "©",
      "1️⃣",
      "→",
      "👩‍⚕️",
      "☝🏽",
    ]);
    expect(adjusted).toEqual(without);
  });

  /** How wide each element with an id is once its emoji have their family. */
  async function selectorWidths(html: string) {
    const page = await browser.newPage();
    await page.setContent(
      `<!doctype html><meta charset="utf-8"><style>${SLACK_LOGO}${await emojiWidth("linux")} body { font: 20px appleLogo, sans-serif }</style>${html}`,
    );
    const measure = () =>
      page.$$eval("[id]", (all) =>
        Object.fromEntries(all.map((el) => [el.id, el.getBoundingClientRect().width])),
      );
    const without = await measure();
    await useSelectorEmoji(page, "linux");
    const once = await measure();
    await useSelectorEmoji(page, "linux");
    const twice = await measure();
    await page.close();
    return { without, once, twice };
  }

  it("makes a character that is an emoji only with a selector, a joiner or a skin tone as wide", async () => {
    const { once, twice } = await selectorWidths(
      '<b id="sign">⚠️</b><br><i id="three">©️❤️⚠️</i><br><span id="joined">👩‍⚕️</span><br><span id="tone">☝🏽</span>',
    );
    // Three in a row may come out 1/32px short, as layout works in 64ths.
    expect(Object.entries(once).map(([id, width]) => [id, Math.round(width * 10) / 10])).toEqual([
      ["sign", 20],
      ["three", 60],
      ["joined", 20],
      ["tone", 20],
    ]);
    expect(twice).toEqual(once);
  });

  it("leaves the text form, a keycap and text beside an emoji as wide as they were", async () => {
    const { without, once } = await selectorWidths(
      '<span id="bare">⚠ ❤ ©</span><br><span id="keycap">1️⃣</span><br><span id="both">⚠ ⚠️</span><br><div>⚠️<span id="inside">⚠</span><span id="word">Healthy 100%</span></div>',
    );
    expect(once).toEqual(without);
  });

  // The only references with a system emoji in a line of normal height. When a later macOS has
  // another emoji font, a new capture of them fails here: update APPLE in emojiWidth.ts.
  it.each(["", "@dark", "@mobile", "@mobile+dark"])(
    "makes a line with an emoji as high as Slack's reference records it: emoji-false%s",
    async (variant) => {
      const page = await browser.newPage();
      await page.route(/^https?:/, (route) => route.abort());
      await loadReference(
        page,
        await readReference(FIXTURES, `extra/fidelity/text-object/emoji-false${variant}`),
      );
      const lato = await Bun.file(
        join(ROOT, "packages/block-kit/fonts/block-kit-text-latin-bold.woff2"),
      ).arrayBuffer();
      await page.addStyleTag({
        content: `@font-face { font-family: Slack-Lato; font-weight: 700; src: url(data:font/woff2;base64,${Buffer.from(lato).toString("base64")}); }${await emojiWidth("linux")}`,
      });
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      const label = await page.locator("button .p-plain_text_element").evaluate((el) => {
        const recorded = el.getBoundingClientRect().height;
        const lineHeight = getComputedStyle(el).lineHeight;
        (el as HTMLElement).style.height = "auto";
        return { recorded, lineHeight, drawn: el.getBoundingClientRect().height };
      });
      await page.close();
      expect(label.lineHeight).toBe("normal");
      expect(label.drawn).toBe(label.recorded);
    },
  );
});

/** Each fixture's HTML, the emoji's size and place written out. */
type Draw = (emoji: string, change?: { size?: number; left?: number; top?: number }) => string;
const box = (content: string) =>
  `<div style="width: 200px; height: 40px; font: 15px/22px appleLogo, sans-serif">${content}</div>`;
const PLACES: Record<string, { slack: string; ours: Draw }> = {
  // A cell cuts off what doesn't fit the width it was frozen at.
  table: {
    slack: box(
      `<span style="display: inline-block; width: 30px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">✅🚀</span>`,
    ),
    ours: (emoji, { size = 15, left = 0, top = 0 } = {}) =>
      box(
        `<span style="display: inline-block; white-space: nowrap; font-size: ${size}px; margin-left: ${left}px; position: relative; top: ${top}px">${emoji}</span>`,
      ),
  },
  section: {
    slack: box(`<span style="display: inline-block; width: 30px">✅🚀</span><span>up</span>`),
    ours: (emoji, { size = 15, left = 0, top = 0 } = {}) =>
      box(
        `<span style="font-size: ${size}px; margin-left: ${left}px; position: relative; top: ${top}px">${emoji}</span><span style="margin-left: ${-left}px">up</span>`,
      ),
  },
  // A label in a line of normal height, 15px above its baseline and 5px below it.
  button: {
    slack: box(
      `<span style="display: flex; align-items: center; box-sizing: border-box; width: 48px; height: 32px; padding: 0 8px; border: 1px solid #888; line-height: normal"><span style="height: 20px">✅🚀</span></span>`,
    ),
    ours: (emoji, { size = 15, left = 0, top = 0 } = {}) =>
      box(
        `<span style="display: inline-flex; align-items: center; box-sizing: border-box; height: 32px; padding: 0 8px; border: 1px solid #888; line-height: normal"><span style="font-size: ${size}px; position: relative; left: ${left}px; top: ${top}px">${emoji}</span></span>`,
      ),
  },
};
const ERRORS: Record<string, (draw: Draw) => string> = {
  none: (draw) => draw("✅🚀"),
  "wrong-character": (draw) => draw("❌🚀"),
  "missing-character": (draw) => draw("✅"),
  "extra-character": (draw) => draw("✅🚀🚀"),
  "font-size": (draw) => draw("✅🚀", { size: 16 }),
  place: (draw) => draw("✅🚀", { left: 1 }),
  "half-a-pixel-low": (draw) => draw("✅🚀", { top: 0.5 }),
};

/**
 * A data table's cell, one line that breaks at any letter: what doesn't fit the first line is cut
 * off. Slack's is frozen at the width of its two emoji on a Mac.
 */
const cell = (style: string, content = "⚠️❤️") =>
  box(
    `<span style="display: block; height: 22px; overflow: hidden; word-break: break-all; ${style}">${content}</span>`,
  );
const CELLS: Record<string, string> = {
  none: cell("width: max-content"),
  "cut-off": cell("width: 29px"),
  "without-selector": cell("width: max-content", "⚠❤️"),
  "font-size": cell("width: max-content; font-size: 16px"),
};

onLinux("compare.ts and a system emoji", () => {
  let work: string;
  let playground: ReturnType<typeof Bun.serve>;
  let results: Map<string, Compared>;
  beforeAll(async () => {
    work = await mkdtemp(join(tmpdir(), "emoji-"));
    playground = Bun.serve({
      port: 0,
      fetch(req) {
        const [place, error] = (new URL(req.url).searchParams.get("render") ?? "").split("/");
        const ours =
          place === "cell"
            ? CELLS[error!]
            : PLACES[place!] && ERRORS[error!]?.(PLACES[place!]!.ours);
        return new Response(
          `<!doctype html><meta charset="utf-8"><body><div id="sbk-render">${ours}</div></body>`,
          { headers: { "content-type": "text/html" } },
        );
      },
    });
    const references = [
      ...Object.entries(PLACES).flatMap(([place, { slack }]) =>
        Object.keys(ERRORS).map((error) => ({ name: `${place}/${error}`, slack })),
      ),
      ...Object.keys(CELLS).map((error) => ({ name: `cell/${error}`, slack: cell("width: 30px") })),
    ];
    for (const { name, slack } of references)
      await writeReference(
        join(work, "references"),
        name,
        `<!doctype html><meta charset="utf-8"><body><div id="sbk-reference">${slack}</div>
<script type="application/json" id="sbk-reference-meta">{"width":200,"height":40}</script></body>`,
      );
    const child = Bun.spawn(
      [
        "bun",
        resolve(import.meta.dir, "compare.ts"),
        `--references=${join(work, "references")}`,
        `--out=${join(work, "out")}`,
        `--base=http://localhost:${playground.port}`,
        "--workers=4",
      ],
      { stdout: "ignore", stderr: "inherit" },
    );
    await child.exited;
    const report = (await Bun.file(join(work, "out/report.json")).json()) as Compared[];
    results = new Map(report.map((result) => [result.name, result]));
  });
  afterAll(async () => {
    playground.stop(true);
    await rm(work, { recursive: true, force: true });
  });

  it("cuts nothing off a cell whose emoji have a selector", () => {
    const { mismatch, text } = results.get("cell/none")!;
    expect({ mismatch, findings: text?.findings }).toEqual({ mismatch: 0, findings: [] });
  });

  it.each([
    ["cut-off", ["missing|⚠️❤️|0", "extra|⚠️|0"]],
    ["without-selector", ["missing|⚠️❤️|0", "extra|⚠❤️|0"]],
    ["font-size", ["width|⚠️❤️|0", "font-size|⚠️❤️|0"]],
  ])("reports a cell of ours that is wrong: %s", (error, findings) => {
    const { mismatch, text } = results.get(`cell/${error}`)!;
    expect(mismatch).toBeGreaterThan(0);
    expect(text?.findings).toEqual(expect.arrayContaining(findings));
  });

  for (const place of Object.keys(PLACES)) {
    it(`finds no difference in a ${place} drawn as the reference has it`, () => {
      const { mismatch, text } = results.get(`${place}/none`)!;
      expect({ mismatch, findings: text?.findings }).toEqual({ mismatch: 0, findings: [] });
    });

    it.each([
      ["wrong-character", ["missing|✅🚀|0", "extra|❌🚀|0"]],
      ["missing-character", ["missing|✅🚀|0", "extra|✅|0"]],
      ["extra-character", ["missing|✅🚀|0", "extra|✅🚀🚀|0"]],
      ["font-size", ["width|✅🚀|0", "font-size|✅🚀|0"]],
      ["place", ["x|✅🚀|0"]],
      // Within the half pixel the text check allows, so only the pixels tell.
      ["half-a-pixel-low", []],
    ])(`reports a planted error in a ${place}: %s`, (error, findings) => {
      const { mismatch, text } = results.get(`${place}/${error}`)!;
      expect(mismatch).toBeGreaterThan(0);
      for (const finding of findings) expect(text?.findings).toContain(finding);
    });
  }
});
