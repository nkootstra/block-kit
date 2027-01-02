// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// The whole of compare.ts, against references and a playground of its own.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PNG } from "pngjs";
import type { Result } from "./baseline";
import { ROOT } from "./paths";
import { writeReference } from "./referenceFile";

const BOX = `<div style="width: 100px; height: 40px; background: #36c"></div>`;
const reference = (
  content: string,
  { layer = "", ...meta }: { layer?: string; [key: string]: unknown } = {},
) => `<!doctype html><body><div id="sbk-reference">${content}</div>${layer}
<script type="application/json" id="sbk-reference-meta">${JSON.stringify({ width: 100, height: 40, ...meta })}</script></body>`;

/** What each fixture's page does besides drawing the reference's box, by the fixture's name. */
const SCRIPTS: Record<string, string> = {
  "demo/hangs": "for (;;);",
  // Its screenshot is fine, but nothing else can be drawn in that page.
  "demo/hangs-later": `addEventListener("pagehide", () => { for (;;); });`,
};

/** What a side of a fixture draws instead of the box, by the fixture's name. */
type Side = (images: string) => string;
const img = (images: string, name: string) =>
  `<div style="width: 100px; height: 40px"><img src="${images}/${name}" width="40" height="40" alt=""></div>`;
/**
 * Text in a font from the image server. Every reference gets the fonts of all of them (fontFaces.ts),
 * so each has a family of its own.
 */
const text =
  (family: string, ...files: string[]): Side =>
  (site) =>
    `<div style="width: 100px; height: 40px; font: 16px ${family}">Hello<style>@font-face { font-family: ${family}; src: ${files.map((file) => `url("${site}/${file}")`).join(", ")}; }</style></div>`;
/** A line down the left of a filled box. */
const card = (line: string, fill: string) =>
  `<div style="box-sizing: border-box; width: 100px; height: 40px; border-left: 1px solid ${line}; background: ${fill}"></div>`;
/**
 * A corner of an axis title, 400 times as large, so that a hair's difference in where it turns shows.
 * Slack's was 32.1484375px wide on its screen and is frozen half a unit wider, with the middle it had.
 */
const title = (middle: string, left = 0) =>
  `<div style="width: 100px; height: 40px; overflow: hidden"><div style="position: relative; width: 0; height: 0; transform-origin: 0 0; transform: translate(-9980px, -10010px) scale(400)"><span style="position:absolute;left:${left}px;top:0px;width:32.15625px;height:18px;background:#36c;rotate:-90deg;transform-origin:${middle}"></span></div></div>`;
const FROZEN = "16.0742px 9px";
const good: Side = (images) => img(images, "good.png");
const SIDES: Record<string, { slack?: Side; ours?: Side }> = {
  "image/good": { slack: good, ours: good },
  "image/second-try": {
    slack: (images) => img(images, "second-try.png"),
    ours: (images) => img(images, "second-try.png"),
  },
  "font/good": { slack: text("Good", "good.woff2"), ours: text("Good", "good.woff2") },
  "font/second-try": {
    slack: text("Second", "second-try.woff2"),
    ours: text("Second", "second-try.woff2"),
  },
  "font/slack-failed": { slack: text("Failed", "failed.woff2"), ours: text("Good", "good.woff2") },
  "font/slack-stalled": {
    slack: text("Stalled", "stalled.woff2"),
    ours: text("Good", "good.woff2"),
  },
  "font/slack-half": { slack: text("Half", "half.woff2"), ours: text("Good", "good.woff2") },
  // Drawn, but from another file than the one asked for first.
  "font/slack-next-file": {
    slack: text("Next", "failed-first.woff2", "good.woff2"),
    ours: text("Good", "good.woff2"),
  },
  "font/ours-failed": {
    slack: text("Good", "good.woff2"),
    ours: text("OursFailed", "ours-failed.woff2"),
  },
  // Drawn with the fallback font on both sides alike, so no pixel differs.
  "font/both-failed": {
    slack: text("Both", "both-failed.woff2"),
    ours: text("Both", "both-failed.woff2"),
  },
  // A line and a fill the pixel diff takes for equal.
  "colors/differ": {
    slack: () => card("#eaeaea", "#ffffff"),
    ours: () => card("#ffffff", "#f8f8f8"),
  },
  // Ours is taken at the size of Slack's picture, so nothing in it shows that ours ends sooner.
  "sizes/shorter": {
    slack: () =>
      `<div style="height: 40px"><div style="height: 30px; background: #36c"></div></div>`,
    ours: () =>
      `<div style="height: 37.5px"><div style="height: 30px; background: #36c"></div></div>`,
  },
  // Ours draws a ring around the box, as a modal's shadow is, where Slack's picture has ended.
  "scale/ring-outside": {
    slack: () => BOX,
    ours: () =>
      `<div style="width: 100px; height: 40px; background: #36c; box-shadow: 0 0 0 4px #000"></div>`,
  },
  "scale/half-pixel-height": {
    slack: () => `<div style="width: 100px; height: 37.5px; background: #36c"></div>`,
    ours: () => `<div style="width: 100px; height: 37.5px; background: #36c"></div>`,
  },
  "scale/last-column": {
    slack: () => BOX,
    ours: () =>
      `<div style="box-sizing: border-box; width: 100px; height: 40px; background: #36c; border-right: 1px solid #000"></div>`,
  },
  "scale/taller": {
    slack: () => BOX,
    ours: () => `<div style="width: 100px; height: 43px; background: #36c"></div>`,
  },
  "title/same": { slack: () => title(FROZEN), ours: () => title("50% 50%") },
  "title/a-pixel-off": { slack: () => title(FROZEN), ours: () => title("50% 50%", 1) },
  "title/turned-elsewhere": { slack: () => title(FROZEN), ours: () => title("16px 9px") },
  // A whole unit from what the box's width says, so not a rounding of the snapshot.
  "title/slack-turned-elsewhere": {
    slack: () => title("16.0625px 9px"),
    ours: () => title("50% 50%"),
  },
  "image/differs": { slack: good, ours: (images) => img(images, "other.png") },
  "image/slack-failed": { slack: (images) => img(images, "failed.png"), ours: good },
  "image/slack-stalled": { slack: (images) => img(images, "stalled.png"), ours: good },
  "image/ours-failed": { slack: good, ours: (images) => img(images, "failed.png") },
  "image/ours-stalled": { slack: good, ours: (images) => img(images, "stalled.png") },
  // Missing on both sides alike, so no pixel differs.
  "image/both-failed": {
    slack: (images) => img(images, "failed.png"),
    ours: (images) => img(images, "failed.png"),
  },
  // Sent as if it were whole: without the check, both sides show the same half and no pixel differs.
  "image/both-half": {
    slack: (images) => img(images, "half.png"),
    ours: (images) => img(images, "half.png"),
  },
  "image/ours-half": { slack: good, ours: (images) => img(images, "half.png") },
  "image/not-a-png": { slack: (images) => img(images, "drawing.svg"), ours: good },
  "image/background-failed": {
    slack: (images) =>
      `<div style="width: 100px; height: 40px; background: url(${images}/failed.png)"></div>`,
    ours: () => `<div style="width: 100px; height: 40px"></div>`,
  },
  // Added after the page loaded, and served by the playground, which compare.ts doesn't ask again.
  "image/ours-never-answers": {
    slack: good,
    ours: () => `<div id="late" style="width: 100px; height: 40px"></div><script>
      addEventListener("load", () => { late.innerHTML = '<img src="/never.png" width="40" height="40">'; });
    </script>`,
  },
};

/**
 * A link's card, which the steps of this fixture's probe open: they click a pill and hover the link.
 * The link's middle is at 74.5px, so the card, 100px wide, belongs at 24.5px. That is recorded as
 * 24px and drawn at 25px, a difference that placing Slack's card by its rule takes away. It does so
 * only if it knows which link the steps left the pointer on, as Slack marks none.
 */
const LINK_CARD = "catalog/agents/task-card@link-card";
const message = (card = "") =>
  `<div style="position: relative; width: 200px; height: 120px"><button class="sbk-task-card__pill" data-ref="1" style="position: absolute; left: 0; top: 100px; width: 20px; height: 20px; padding: 0; border: 0"></button><a class="sbk-link" data-ref="2" style="position: absolute; left: 50px; top: 100px; width: 49px; height: 20px; background: #888"></a>${card}<style>body { margin: 0; }</style></div>`;
const linkCard = (left: number, attribute: string) =>
  `<div ${attribute} style="position: absolute; left: ${left}px; top: 40px"><div style="box-sizing: border-box; width: 100px; height: 40px; background: #36c; color: #36c"><span style="display: inline-block; min-width: 100px; height: 40px">Card</span></div></div>`;
/** A dialog with a scrolled body, and over it a scrolled list with a strip scrolled sideways. */
const SCROLLED_LIST = "demo/scrolled-list";
const grays = (n: number, size: string) =>
  Array.from({ length: n }, (_, i) => {
    const gray = 20 + i * 11;
    return `<div style="flex: none; ${size}; background: rgb(${gray}, ${gray}, ${gray})"></div>`;
  }).join("");
const DIALOG = `<div class="sbk-confirm" data-ref="3" style="width: 160px; height: 120px; overflow: hidden">${grays(20, "height: 28px")}</div>`;
const LIST = `<div style="width: 100px"><div data-ref="1" class="down" style="height: 60px; overflow: hidden">${grays(20, "height: 28px")}</div><div data-ref="2" class="sideways" style="display: flex; height: 20px; overflow: hidden">${grays(20, "width: 28px")}</div></div>`;
/**
 * A question over a modal. A snapshot has the modal above the question, near enough for its shadow to
 * fall over it. `radius` is that of the question's corners.
 */
const SHADOW = "box-shadow: 0 18px 48px rgba(0, 0, 0, 0.9)";
const question = (radius: number, attributes = "", shadow = "none") =>
  `<div ${attributes} style="width: 160px; height: 80px; border-radius: ${radius}px; background: #fff; box-shadow: ${shadow}"></div>`;
const MENU = `<div style="width: 100px; height: 40px; background: #36c"></div>`;
const questionOverModal = (ours: string, { menu = false, shadow = "none" } = {}) => ({
  reference: `<!doctype html><body><div id="sbk-reference" style="position: relative; width: 200px"><div class="p-bkb_preview_modal" style="height: 100px; background: #fff; ${SHADOW}"></div>${menu ? `<div data-sbk-layer="popover" style="position: absolute; left: 30px; top: 20px">${MENU}</div>` : ""}</div><div data-sbk-layer="dialog" style="width: max-content">${question(12, "", shadow)}</div>
<script type="application/json" id="sbk-reference-meta">${JSON.stringify({
    width: 200,
    height: 100,
    layers: [
      ...(menu ? [{ kind: "popover", x: 30, y: 20, width: 100, height: 40 }] : []),
      { kind: "dialog", x: 0, y: 0, width: 160, height: 80 },
    ],
  })}</script></body>`,
  ours: `<div style="position: relative">${ours}${menu ? `<div class="sbk-popover" style="position: absolute; left: 30px; top: 20px">${MENU}</div>` : ""}</div>`,
});
const CONFIRM = 'class="sbk-confirm"';
/** A ring close around the question, dark enough to show in its corners. */
const RING = "0 0 0 4px #000";
const POPOVERS: Record<string, { reference: string; ours: string }> = {
  "question/same": questionOverModal(question(12, CONFIRM)),
  "question/same-with-menu": questionOverModal(question(12, CONFIRM), { menu: true }),
  "question/same-with-ring": questionOverModal(question(12, CONFIRM, RING), { shadow: RING }),
  "question/square-corners": questionOverModal(question(0, CONFIRM, RING), { shadow: RING }),
  "question/rounder-corners": questionOverModal(question(16, CONFIRM, RING), { shadow: RING }),
  "question/no-ring": questionOverModal(question(12, CONFIRM), { shadow: RING }),
  [LINK_CARD]: {
    reference: reference(message(), {
      width: 200,
      height: 120,
      layer: linkCard(24, 'data-sbk-layer="popover"'),
      layers: [{ kind: "popover", x: 24, y: 40, width: 100, height: 40 }],
      targets: { "pill-1": "1", "link-1": "2" },
    }),
    ours: message(linkCard(25, 'class="sbk-popover"')),
  },
  [SCROLLED_LIST]: {
    reference: `<!doctype html><body><div id="sbk-reference" style="position: relative; width: 200px"><div data-sbk-layer="popover" style="position: absolute; left: 30px; top: 20px">${LIST}</div></div><div data-sbk-layer="dialog" style="width: max-content">${DIALOG}</div>
<script type="application/json" id="sbk-reference-meta">${JSON.stringify({
      width: 200,
      height: 200,
      layers: [
        { kind: "popover", x: 30, y: 20, width: 100, height: 80 },
        { kind: "dialog", x: 0, y: 0, width: 160, height: 120 },
      ],
      scrolledDown: [
        { ref: "1", scrollHeight: 560, clientHeight: 60, scrollTop: 252 },
        { ref: "3", scrollHeight: 560, clientHeight: 120, scrollTop: 150 },
      ],
      hiddenScrollers: [{ ref: "2", scrollWidth: 560, clientWidth: 100, scrollLeft: 140 }],
    })}</script></body>`,
    ours: `<div style="position: relative">${DIALOG}<div class="sbk-popover" style="position: absolute; left: 30px; top: 20px">${LIST}</div></div><style>body { margin: 0; }</style><script>
      document.querySelector(".sbk-confirm").scrollTop = 150;
      document.querySelector(".down").scrollTop = 252;
      document.querySelector(".sideways").scrollLeft = 140;
    </script>`,
  },
};

const png = (red: number) => {
  const image = new PNG({ width: 40, height: 40 });
  for (let i = 0; i < image.data.length; i += 4) image.data.set([red, 0, 0, 255], i);
  return new Uint8Array(PNG.sync.write(image));
};
const send = (body: Uint8Array<ArrayBuffer> | string, type = "image/png") =>
  new Response(body, { headers: { "content-type": type } });
const LATO = new Uint8Array(
  await Bun.file(
    join(ROOT, "packages/block-kit/fonts/block-kit-text-latin-regular.woff2"),
  ).arrayBuffer(),
);
const font = (bytes = LATO) => new Response(bytes, { headers: { "content-type": "font/woff2" } });
const never = () => new Promise<Response>(() => {});

let work: string;
/** Another site's images, as Slack's CDN is to the playground. */
let cdn: ReturnType<typeof Bun.serve>;
const images = () => `http://localhost:${cdn.port}`;
/** How often each image was asked for since the last run started. */
let asked: Record<string, number> = {};
let playground: ReturnType<typeof Bun.serve>;
/** The compare.ts running now, for the page of `demo/crashes`. */
let running: number;
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), "compare-"));
  cdn = Bun.serve({
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      asked[path] = (asked[path] ?? 0) + 1;
      if (path === "/good.png") return send(png(200));
      if (path === "/other.png") return send(png(20));
      if (path === "/half.png") return send(png(200).slice(0, 60));
      if (path === "/drawing.svg")
        return send(`<svg xmlns="http://www.w3.org/2000/svg"/>`, "image/svg+xml");
      if (path === "/second-try.png" && asked[path] > 1) return send(png(200));
      if (path === "/good.woff2") return font();
      if (path === "/half.woff2") return font(LATO.slice(0, LATO.length / 2));
      if (path === "/second-try.woff2" && asked[path] > 1) return font();
      if (path.startsWith("/stalled.")) return never();
      return new Response("busy", { status: 503 });
    },
  });
  playground = Bun.serve({
    port: 0,
    fetch(req) {
      if (new URL(req.url).pathname === "/never.png") return never();
      const name = new URL(req.url).searchParams.get("render") ?? "";
      if (name === "demo/crashes") killPages(running);
      const script = SCRIPTS[name] ?? "";
      return new Response(
        `<!doctype html><body><div id="sbk-render">${(POPOVERS[name] ?? POPOVERS[`${name}@link-card`])?.ours ?? SIDES[name]?.ours?.(images()) ?? BOX}</div><script>${script}</script></body>`,
        { headers: { "content-type": "text/html" } },
      );
    },
  });
});
afterAll(async () => {
  playground.stop(true);
  cdn.stop(true);
  await rm(work, { recursive: true, force: true });
});

/** Kills the processes that draw the pages of the browser `pid` started, as running out of memory does. */
function killPages(pid: number): void {
  const processes = Bun.spawnSync(["ps", "-axo", "pid=,ppid=,command="])
    .stdout.toString()
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
    .filter((match) => match !== null)
    .map(([, id, parent, command]) => ({ id: Number(id), parent: Number(parent), command }));
  const kill = (parent: number) => {
    for (const child of processes.filter((p) => p.parent === parent)) {
      if (child.command!.includes("--type=renderer")) process.kill(child.id, "SIGKILL");
      kill(child.id);
    }
  };
  kill(pid);
}

/** Runs compare.ts on references named `names`, and reads what it wrote. */
async function compare(names: string[], workers: number, options: string[] = []) {
  const dir = await mkdtemp(join(work, "run-"));
  asked = {};
  for (const name of names) {
    const content = SIDES[name]?.slack?.(images()) ?? BOX;
    await writeReference(
      join(dir, "references"),
      name,
      POPOVERS[name]?.reference ?? reference(content),
    );
  }
  const child = Bun.spawn(
    [
      "bun",
      resolve(import.meta.dir, "compare.ts"),
      `--references=${join(dir, "references")}`,
      `--out=${join(dir, "out")}`,
      `--base=http://localhost:${playground.port}`,
      `--workers=${workers}`,
      "--timeout=10",
      ...options,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  running = child.pid;
  const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  const results = (await Bun.file(join(dir, "out/report.json")).json()) as Result[];
  return { exitCode, stderr, rows: results.map((r) => [r.name, r.error ?? r.mismatch]), results };
}

describe("compare.ts --workers", () => {
  it("reports every reference in the same order, whatever the number of workers", async () => {
    const names = ["a", "b", "c", "d", "e", "f"].map((name) => `demo/${name}`);
    const [one, four] = [await compare(names, 1), await compare(names, 4)];
    expect(one).toMatchObject({ exitCode: 0, stderr: "", rows: names.map((name) => [name, 0]) });
    expect(four).toEqual(one);
  }, 60_000);

  it("reports a line and a fill in another color, though no pixel counts, and no emoji or image", async () => {
    const { results } = await compare(["colors/differ", "image/differs"], 2);
    expect(results).toMatchObject([
      {
        mismatch: 0,
        colors: [
          { slack: "#eaeaea", ours: "#ffffff", length: 40, direction: "down", x: 0, y: 0 },
          { slack: "#ffffff", ours: "#f8f8f8", length: 99, direction: "across", x: 1, y: 0 },
        ],
      },
      { mismatch: 1600, colors: [] },
    ]);
  }, 60_000);

  it("reports a preview that is shorter than Slack's, though the pictures are equal", async () => {
    const { results } = await compare(["demo/a", "sizes/shorter"], 1);
    expect(results).toMatchObject([
      { mismatch: 0, sizes: [] },
      { mismatch: 0, sizes: [{ box: "preview", side: "height", slack: 40, ours: 37.5 }] },
    ]);
  }, 60_000);

  it("fails a reference whose page hangs, during or after its screenshot, and draws the rest", async () => {
    const { exitCode, stderr, rows } = await compare(
      ["demo/a", "demo/b", "demo/hangs", "demo/hangs-later", "demo/x", "demo/y"],
      2,
    );
    const error = "the browser crashed or hung: Not finished after 10 seconds";
    expect(rows).toEqual([
      ["demo/a", 0],
      ["demo/b", 0],
      ["demo/hangs", error],
      ["demo/hangs-later", error],
      ["demo/x", 0],
      ["demo/y", 0],
    ]);
    expect(exitCode).toBe(1);
    expect(stderr).toContain(`demo/hangs: ${error}`);
  }, 60_000);

  it("fails a reference whose page crashes, and draws the rest", async () => {
    const { exitCode, stderr, rows, results } = await compare(
      ["demo/a", "demo/crashes", "demo/x"],
      1,
    );
    const error = "the browser crashed or hung: goto: Page crashed";
    expect(rows).toEqual([
      ["demo/a", 0],
      ["demo/crashes", error],
      ["demo/x", 0],
    ]);
    // Without a number, or two reports would show the failure as a gain.
    expect(results[1]).toEqual({
      name: "demo/crashes",
      reference: { width: 0, height: 0 },
      error,
    });
    expect(exitCode).toBe(1);
    expect(stderr).toContain(`demo/crashes: ${error}`);
  }, 60_000);
});

describe("compare.ts --scale", () => {
  const size = (width: number, height: number) => ({ width, height });

  it.each([
    { scale: 1, full: size(100, 40), half: size(100, 38) },
    { scale: 2, full: size(200, 80), half: size(200, 76) },
  ])(
    "takes ours at the size of Slack's picture, without what it draws outside it, at $scale",
    async ({ scale, full, half }) => {
      const { results } = await compare(["scale/half-pixel-height", "scale/ring-outside"], 1, [
        `--scale=${scale}`,
      ]);
      expect(results).toMatchObject([
        { name: "scale/half-pixel-height", reference: half, actual: half, mismatch: 0 },
        { name: "scale/ring-outside", reference: full, actual: full, mismatch: 0 },
      ]);
    },
    60_000,
  );

  it.each([
    { scale: 1, full: size(100, 40), taller: size(100, 43), column: 40, rows: 300 },
    { scale: 2, full: size(200, 80), taller: size(200, 86), column: 160, rows: 1200 },
  ])(
    "still reports the last column inside the picture, and a box of ours that ends below it, at $scale",
    async ({ scale, full, taller, column, rows }) => {
      const { results } = await compare(["scale/last-column", "scale/taller"], 1, [
        `--scale=${scale}`,
      ]);
      expect(results).toMatchObject([
        { name: "scale/last-column", reference: full, actual: full, mismatch: column },
        { name: "scale/taller", reference: full, actual: taller, mismatch: rows },
      ]);
    },
    60_000,
  );
});

describe("compare.ts and a chart's axis title", () => {
  it("turns Slack's around the middle of the box it was frozen in", async () => {
    const { rows, stderr } = await compare(["title/same"], 1);
    expect({ rows, stderr }).toEqual({ rows: [["title/same", 0]], stderr: "" });
  }, 60_000);

  it.each(["a-pixel-off", "turned-elsewhere", "slack-turned-elsewhere"])(
    "still reports a title of ours in another place: %s",
    async (error) => {
      const { rows } = await compare([`title/${error}`], 1);
      expect(Number(rows[0]![1])).toBeGreaterThan(100);
    },
    60_000,
  );
});

describe("compare.ts --hinting", () => {
  it("places the card of the link that recorded steps left the pointer on by its rule", async () => {
    const plain = await compare([LINK_CARD], 1);
    const hinted = await compare([LINK_CARD], 1, ["--hinting"]);
    // Where it was recorded, a column of pixels differs on both sides of the card.
    expect(Number(plain.rows[0]![1])).toBeGreaterThan(40);
    expect(hinted.rows).toEqual([[LINK_CARD, 0]]);
  }, 60_000);
});

describe("compare.ts and a scrolled list over a scrolled dialog", () => {
  it("shows both scrolled to where Slack's were", async () => {
    const { rows, stderr } = await compare([SCROLLED_LIST], 1);
    expect({ rows, stderr }).toEqual({ rows: [[SCROLLED_LIST, 0]], stderr: "" });
  }, 60_000);
});

describe("compare.ts and a question over a modal", () => {
  it("leaves the modal's shadow out of the question's corners, and the question's own in", async () => {
    const names = ["question/same", "question/same-with-menu", "question/same-with-ring"];
    const { rows, stderr } = await compare(names, 2);
    expect({ rows, stderr }).toEqual({ rows: names.map((name) => [name, 0]), stderr: "" });
  }, 60_000);

  it.each(["square-corners", "rounder-corners", "no-ring"])(
    "still reports a question of ours with a wrong corner: %s",
    async (error) => {
      const { rows } = await compare([`question/${error}`], 1);
      expect(Number(rows[0]![1])).toBeGreaterThan(10);
    },
    60_000,
  );
});

describe("compare.ts and images", () => {
  it("fails a reference with an image that doesn't load, and names the image and the side", async () => {
    const names = [
      "image/background-failed",
      "image/both-failed",
      "image/both-half",
      "image/good",
      "image/not-a-png",
      "image/ours-failed",
      "image/ours-half",
      "image/ours-never-answers",
      "image/ours-stalled",
      "image/slack-failed",
      "image/slack-stalled",
    ];
    const { exitCode, stderr, rows } = await compare(names, 4);
    const slack = `waiting for the images on Slack's side: ${images()}`;
    const ours = `waiting for the images on our side: ${images()}`;
    const cut = "a PNG that is cut short or damaged";
    expect(rows).toEqual([
      ["image/background-failed", `${slack}/failed.png didn't load (HTTP 503)`],
      ["image/both-failed", `${slack}/failed.png didn't load (HTTP 503)`],
      ["image/both-half", `${slack}/half.png didn't load (${cut})`],
      ["image/good", 0],
      [
        "image/not-a-png",
        `${slack}/drawing.svg didn't load (not a PNG, the only kind that can be checked: add this kind to imageProblem in tools/visual/src/remoteImages.ts)`,
      ],
      ["image/ours-failed", `${ours}/failed.png didn't load (HTTP 503)`],
      ["image/ours-half", `${ours}/half.png didn't load (${cut})`],
      [
        "image/ours-never-answers",
        `waiting for the images on our side: http://localhost:${playground.port}/never.png didn't answer in 3 seconds`,
      ],
      ["image/ours-stalled", `${ours}/stalled.png didn't load (no answer in ${10 / 15} seconds)`],
      ["image/slack-failed", `${slack}/failed.png didn't load (HTTP 503)`],
      ["image/slack-stalled", `${slack}/stalled.png didn't load (no answer in ${10 / 15} seconds)`],
    ]);
    expect(exitCode).toBe(1);
    expect(stderr).toContain(`image/slack-failed: ${slack}/failed.png didn't load (HTTP 503)`);
    // Fetched once for the whole run, however many references show them.
    expect(asked).toEqual({
      "/good.png": 1,
      "/failed.png": 3,
      "/stalled.png": 3,
      "/half.png": 3,
      "/drawing.svg": 3,
    });
  }, 60_000);

  it("compares as usual when an image loads on the second try, and logs the try", async () => {
    const { exitCode, stderr, rows } = await compare(["image/second-try"], 1);
    expect(rows).toEqual([["image/second-try", 0]]);
    expect(exitCode).toBe(0);
    expect(stderr).toContain(`${images()}/second-try.png: HTTP 503, trying again (2 of 3)`);
  }, 60_000);

  it("still reports an image that differs", async () => {
    const { rows } = await compare(["image/differs", "image/good"], 1);
    expect(rows).toEqual([
      ["image/differs", 40 * 40],
      ["image/good", 0],
    ]);
  }, 60_000);
});

describe("compare.ts and fonts", () => {
  it("fails a reference with a font that doesn't load, and names the font and the side", async () => {
    const names = [
      "font/both-failed",
      "font/good",
      "font/ours-failed",
      "font/slack-failed",
      "font/slack-half",
      "font/slack-next-file",
      "font/slack-stalled",
    ];
    const { exitCode, stderr, rows } = await compare(names, 4);
    const slack = `waiting for the fonts on Slack's side: ${images()}`;
    const ours = `waiting for the fonts on our side: ${images()}`;
    const half = Math.floor(LATO.length / 2);
    expect(rows).toEqual([
      ["font/both-failed", `${slack}/both-failed.woff2 didn't load (HTTP 503)`],
      ["font/good", 0],
      ["font/ours-failed", `${ours}/ours-failed.woff2 didn't load (HTTP 503)`],
      ["font/slack-failed", `${slack}/failed.woff2 didn't load (HTTP 503)`],
      [
        "font/slack-half",
        `${slack}/half.woff2 didn't load (only ${half} of the font's ${LATO.length} bytes arrived)`,
      ],
      ["font/slack-next-file", `${slack}/failed-first.woff2 didn't load (HTTP 503)`],
      [
        "font/slack-stalled",
        `${slack}/stalled.woff2 didn't load (no answer in ${10 / 15} seconds)`,
      ],
    ]);
    expect(exitCode).toBe(1);
    expect(stderr).toContain(`font/slack-failed: ${slack}/failed.woff2 didn't load (HTTP 503)`);
    // Fetched once for the whole run, however many references use them.
    expect(asked).toMatchObject({ "/good.woff2": 1, "/failed.woff2": 3, "/stalled.woff2": 3 });
  }, 60_000);

  it("compares as usual when a font loads on the second try, and logs the try", async () => {
    const { exitCode, stderr, rows } = await compare(["font/second-try"], 1);
    expect(rows).toEqual([["font/second-try", 0]]);
    expect(exitCode).toBe(0);
    expect(stderr).toBe(`font ${images()}/second-try.woff2: HTTP 503, trying again (2 of 3)\n`);
  }, 60_000);
});
