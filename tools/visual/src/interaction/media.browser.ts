// Interaction tests, run in every engine: see helpers.ts.
import { afterAll, beforeAll, beforeEach, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { type Mount, settle, tabTo } from "./harness";
import { becomes, BLUE, fixture, greenExtent, inEachEngine, plain, style } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

/** A solid green 1254 x 1254 image, the size of the logo the slack_file references use. */
const GREEN_SQUARE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1254" height="1254"><rect width="1254" height="1254" fill="#00c800"/></svg>',
)}`;

inEachEngine((engine, harness) => {
  describe("videos", () => {
    // catalog/container/media-preview@focus-video-1: Slack rings the thumbnail's overlay button,
    // a box the thumbnail's size rounded 4px, inside an overlay that clips it. Only the ring's
    // corners, between the rounding and the box's square edge, show.
    it("rings a thumbnail reached with the keyboard inside its box, rounded 4px", async () => {
      const page = await harness.open(await fixture("catalog/container/media-preview"));
      await tabTo(page, ".sbk-video__frame");
      await settle(page);
      const frame = await style(page, ".sbk-video__frame");
      const ring = await page
        .locator(".sbk-video__frame")
        .first()
        .evaluate((el) => {
          const s = getComputedStyle(el, "::after");
          const box = el.getBoundingClientRect();
          return {
            boxShadow: s.boxShadow,
            radius: s.borderTopLeftRadius,
            size: [s.width, s.height],
            frame: [`${box.width}px`, `${box.height}px`],
            clip: getComputedStyle(el).overflow,
          };
        });
      expect({
        outline: frame.outlineStyle,
        shadow: frame.boxShadow,
        ring: ring.boxShadow.startsWith(`${BLUE} 0px 0px 0px 1px`),
        radius: ring.radius,
        size: ring.size,
        clip: ring.clip,
      }).toEqual({
        outline: "none",
        shadow: "none",
        ring: true,
        radius: "4px",
        size: ring.frame,
        clip: "hidden",
      });
    });
  });

  // Since 18 December 2026 Slack draws the caret after an image's or a video's title as a
  // `c-icon_button--size_xsmall`: a 24px square in the icon buttons' secondary gray, and since
  // 23 December 2026 its centered glyph is 16px. It's taller than the line it sits on, so an
  // image's title row is 25.5px (catalog/image/title, catalog/container/media-preview).
  describe("image and video carets", () => {
    const caret = (page: Page, button: string) =>
      page
        .locator(button)
        .first()
        .evaluate((el) => {
          const box = el.getBoundingClientRect();
          const glyph = el.querySelector("svg")!.getBoundingClientRect();
          return {
            button: [box.width, box.height],
            glyph: [glyph.width, glyph.height],
            centered: [glyph.left - box.left, glyph.top - box.top],
            radius: getComputedStyle(el).borderTopLeftRadius,
            color: getComputedStyle(el).color,
          };
        });
    const SLACK = { button: [24, 24], glyph: [16, 16], centered: [4, 4], radius: "8px" };

    for (const [theme, color] of [
      ["light", "rgb(69, 68, 71)"],
      ["dark", "rgb(185, 186, 189)"],
    ] as const) {
      it(`draws an image's caret as a 24px icon button in the ${theme} theme`, async () => {
        const page = await harness.open({ ...(await fixture("catalog/image/title")), theme });
        expect(await caret(page, ".sbk-image__toggle")).toEqual({ ...SLACK, color });
      });

      it(`draws a video's caret as a 24px icon button in the ${theme} theme`, async () => {
        const page = await harness.open({
          ...(await fixture("catalog/container/media-preview")),
          theme,
        });
        expect(await caret(page, ".sbk-video__expand")).toEqual({ ...SLACK, color });
      });
    }

    // Where the 24px button lands on the caption's baseline depends on the engine's font metrics:
    // Chromium, which the references are measured in, lays the row out at Slack's 25.5px, while
    // Firefox and WebKit may land a quarter pixel either side on Linux.
    it("makes an image's title row about 3px taller, as Slack's caret button does", async () => {
      const page = await harness.open(await fixture("catalog/image/title"));
      const row = await page.locator(".sbk-image__title").first().boundingBox();
      if (engine === "chromium") expect(row!.height).toBe(25.5);
      else expect(Math.abs(row!.height - 25.5)).toBeLessThanOrEqual(0.25);
    });
  });

  // Video and image icons: triangles of our own, tuned against Slack's pixels, each filled and
  // stroked in its text color so the stroke's round joins round its corners. These read one
  // where it shows on the page.
  type TriangleEdges = [number, "fill" | "stroke", number[][]][];
  /** A triangle's corners in its 20-unit box (without the stroke), stroke width and page size. */
  const drawnTriangle = (svg: Locator) =>
    svg.evaluate((el) => {
      const path = el.querySelector("path")!;
      const b = path.getBBox();
      const box = el.getBoundingClientRect();
      return {
        box: [b.x, b.y, b.x + b.width, b.y + b.height],
        stroke: getComputedStyle(path).strokeWidth,
        size: [box.width, box.height],
        shapes: el.querySelectorAll("path, circle, rect, polygon").length,
      };
    });
  const expectDrawn = async (
    svg: Locator,
    expected: { box: number[]; stroke: string; size: number[] },
  ) => {
    const drawn = await drawnTriangle(svg);
    drawn.box.forEach((v, i) => expect(Math.abs(v - expected.box[i]!)).toBeLessThan(0.02));
    expect({ stroke: drawn.stroke, size: drawn.size, shapes: drawn.shapes }).toEqual({
      stroke: expected.stroke,
      size: expected.size,
      shapes: 1,
    });
  };
  // The edges the corners can't see. Each pair of points sits just inside and just outside one
  // tuned edge, in the icon's own units: the fill's edges 0.07 inside and outside each side, and
  // the stroke's 0.07 from either side of each side and 0.15 from each round join, whose
  // hit-testing engines approximate. Pairs are [x, y inside, x, y outside].
  const expectEdges = async (svg: Locator, edges: TriangleEdges) => {
    for (const [index, part, pairs] of edges) {
      const hits = await svg.evaluate(
        (el, [index, part, pairs]) => {
          const shape = el.querySelectorAll<SVGGeometryElement>("path")[index]!;
          return pairs.map(([ix, iy, ox, oy]) => {
            const hit = (x: number, y: number) =>
              part === "fill"
                ? shape.isPointInFill(new DOMPoint(x, y))
                : shape.isPointInStroke(new DOMPoint(x, y));
            return [hit(ix!, iy!), hit(ox!, oy!)];
          });
        },
        [index, part, pairs] as const,
      );
      expect({ part, hits }).toEqual({ part, hits: pairs.map(() => [true, false]) });
    }
  };
  // Geometry can't see paint. The triangle fills and strokes in the icon's text color at full
  // opacity, with round joins, and every element from it up to the svg is opaque and visible.
  const expectPaint = async (svg: Locator, color: string) => {
    const paint = await svg.evaluate((el) => {
      const path = el.querySelector("path")!;
      const style = getComputedStyle(path);
      let opacity = 1;
      for (let e: Element | null = path; e && e !== el.parentElement; e = e.parentElement) {
        opacity *= Number(getComputedStyle(e).opacity);
      }
      return {
        color: getComputedStyle(el).color,
        fill: [style.fill, Number(style.fillOpacity)],
        stroke: [style.stroke, Number(style.strokeOpacity)],
        join: style.strokeLinejoin,
        visibility: style.visibility,
        opacity,
      };
    });
    expect(paint).toEqual({
      color,
      fill: [color, 1],
      stroke: [color, 1],
      join: "round",
      visibility: "visible",
      opacity: 1,
    });
  };
  // The expand caret after a video's or an image's title is one drawing (MediaCaret), pointing
  // down, at 16px in the icon buttons' gray.
  const MEDIA_CARET_DOWN = {
    drawn: { box: [6.4, 8.13, 13.6, 12.18], stroke: "1.78px", size: [16, 16] },
    edges: [
      [
        0,
        "fill",
        [
          [10.0, 8.2, 10.0, 8.06],
          [11.75, 10.11, 11.85, 10.2],
          [8.25, 10.11, 8.15, 10.2],
        ],
      ],
      [
        0,
        "stroke",
        [
          [10.0, 8.95, 10.0, 9.09],
          [10.0, 7.31, 10.0, 7.17],
          [11.19, 9.61, 11.08, 9.52],
          [12.41, 10.7, 12.52, 10.79],
          [8.81, 9.61, 8.92, 9.52],
          [7.59, 10.7, 7.48, 10.79],
          [5.72, 7.83, 5.45, 7.7],
          [14.28, 7.83, 14.55, 7.7],
          [10.0, 12.92, 10.0, 13.22],
        ],
      ],
    ] as TriangleEdges,
    color: "rgb(69, 68, 71)",
  };

  describe("video icon drawings", () => {
    // The play pill's triangle and the title's expand caret, where they show in a reference
    // fixture.
    const SPOTS: Record<string, string> = {
      play: ".sbk-video__play svg",
      caret: ".sbk-video__expand svg",
    };
    const svgOf = async (name: string) => {
      const page = await harness.open(await fixture("catalog/container/media-preview"));
      return page.locator(SPOTS[name]!).first();
    };

    const DRAWN: [string, { box: number[]; stroke: string; size: number[] }][] = [
      ["play", { box: [4.14, 3.03, 16.49, 16.97], stroke: "3.29px", size: [20, 20] }],
      ["caret", MEDIA_CARET_DOWN.drawn],
    ];
    for (const [name, expected] of DRAWN) {
      it(`draws the ${name} icon at its tuned size`, async () => {
        await expectDrawn(await svgOf(name), expected);
      });
    }

    const PROBES: Record<string, TriangleEdges> = {
      play: [
        [
          0,
          "fill",
          [
            [10.28, 6.58, 10.35, 6.45],
            [10.28, 13.42, 10.35, 13.55],
            [4.21, 10.0, 4.07, 10.0],
          ],
        ],
        [
          0,
          "stroke",
          [
            [9.54, 7.89, 9.47, 8.01],
            [11.09, 5.14, 11.16, 5.02],
            [9.54, 12.11, 9.47, 11.99],
            [11.09, 14.86, 11.16, 14.98],
            [5.71, 10.0, 5.85, 10.0],
            [2.56, 10.0, 2.42, 10.0],
            [3.39, 1.74, 3.23, 1.48],
            [17.98, 10.0, 18.28, 10.0],
            [3.39, 18.26, 3.23, 18.52],
          ],
        ],
      ],
      caret: MEDIA_CARET_DOWN.edges,
    };
    for (const [name, edges] of Object.entries(PROBES)) {
      it(`puts the ${name} icon's edges where they were tuned`, async () => {
        await expectEdges(await svgOf(name), edges);
      });
    }

    // White on the play pill, the icon buttons' gray for the caret.
    for (const [name, color] of [
      ["play", "rgb(255, 255, 255)"],
      ["caret", MEDIA_CARET_DOWN.color],
    ] as const) {
      it(`paints the ${name} icon opaque, in its text color`, async () => {
        await expectPaint(await svgOf(name), color);
      });
    }
  });

  // Slack's `outline-ter`, on the photo's edge (catalog/image/title and its @dark reference).
  describe("image outline", () => {
    for (const [theme, color] of [
      ["light", "rgba(94, 93, 96, 0.13)"],
      ["dark", "rgba(121, 124, 129, 0.3)"],
    ] as const) {
      it(`outlines an image in Slack's ${theme} color`, async () => {
        const page = await harness.open({ ...(await fixture("catalog/image/title")), theme });
        const { boxShadow } = await style(page, ".sbk-image__frame");
        expect(boxShadow).toBe(`${color} 0px 0px 0px 1px inset`);
      });
    }
  });

  describe("image caret drawings", () => {
    // The caret after catalog/image/title's caption: pointing down while the image shows, and
    // right once the caret is pressed and the image hidden (catalog/image/title@hidden). The down
    // caret is the video title's; the right one is it turned a quarter.
    const svgOf = async (name: string) => {
      const page = await harness.open(await fixture("catalog/image/title"));
      if (name === "right") {
        await page.locator(".sbk-image__toggle").first().click();
        // Off the button, so it shows its resting gray rather than its hover color.
        await page.mouse.move(0, 0);
        await settle(page);
      }
      return page.locator(".sbk-image__caret").first();
    };

    const DRAWN: [string, { box: number[]; stroke: string; size: number[] }][] = [
      ["down", MEDIA_CARET_DOWN.drawn],
      ["right", { ...MEDIA_CARET_DOWN.drawn, box: [8.13, 6.4, 12.18, 13.6] }],
    ];
    for (const [name, expected] of DRAWN) {
      it(`draws the ${name} caret at its tuned size`, async () => {
        await expectDrawn(await svgOf(name), expected);
      });
    }

    const PROBES: Record<string, TriangleEdges> = {
      down: MEDIA_CARET_DOWN.edges,
      right: [
        [
          0,
          "fill",
          [
            [10.11, 8.25, 10.2, 8.15],
            [10.11, 11.75, 10.2, 11.85],
            [8.2, 10.0, 8.06, 10.0],
          ],
        ],
        [
          0,
          "stroke",
          [
            [9.61, 8.81, 9.52, 8.92],
            [10.7, 7.59, 10.79, 7.48],
            [9.61, 11.19, 9.52, 11.08],
            [10.7, 12.41, 10.79, 12.52],
            [8.95, 10.0, 9.09, 10.0],
            [7.31, 10.0, 7.17, 10.0],
            [7.83, 5.72, 7.7, 5.45],
            [12.92, 10.0, 13.22, 10.0],
            [7.83, 14.28, 7.7, 14.55],
          ],
        ],
      ],
    };
    for (const [name, edges] of Object.entries(PROBES)) {
      it(`puts the ${name} caret's edges where they were tuned`, async () => {
        await expectEdges(await svgOf(name), edges);
      });
    }

    for (const [name] of DRAWN) {
      it(`paints the ${name} caret opaque, in the icon buttons' gray`, async () => {
        await expectPaint(await svgOf(name), MEDIA_CARET_DOWN.color);
      });
    }
  });

  // Measured from Block Kit Builder's slack_file references: a 1254px square logo shows at 400 x 400
  // in a 432px-wide message and fills the width (320 x 320) on mobile, as an image_url does.
  describe("image block sizes", () => {
    const FILE = "https://files.slack.com/files-pri/T0000001-F0000001/file";
    const image = (source: object) => [{ type: "image", ...source, alt_text: "logo" }];
    for (const theme of ["light", "dark"] as const) {
      it(`${theme}: caps a resolved slack_file at 400 x 400`, async () => {
        const page = await harness.open({
          blocks: image({ slack_file: { url: FILE } }),
          slackFiles: { [FILE]: { url: GREEN_SQUARE, size: 400_401 } },
          theme,
        });
        expect(await greenExtent(page, ".sbk-image__frame")).toEqual({ width: 400, height: 400 });
      });

      it(`${theme}: keeps a slack_file square within a narrow message`, async () => {
        const page = await harness.open(
          {
            blocks: image({ slack_file: { url: FILE } }),
            slackFiles: { [FILE]: { url: GREEN_SQUARE } },
            theme,
          },
          { viewport: { width: 300, height: 700 } },
        );
        const { width, height } = await greenExtent(page, ".sbk-image__frame");
        expect(width).toBeLessThan(300);
        expect(Math.abs(width - height)).toBeLessThanOrEqual(1);
      });

      it(`${theme}: caps an image_url at 400px high`, async () => {
        const page = await harness.open({ blocks: image({ image_url: GREEN_SQUARE }), theme });
        expect(await greenExtent(page, ".sbk-image__frame")).toEqual({ width: 400, height: 400 });
      });
    }
  });

  // extra/fidelity/image/slack-file-landscape and extra/context/slack-file-landscape: the same photo as
  // a file and by its URL is as large, on its own and in a container. A view isn't recorded.
  describe("a slack_file next to the same image by URL", () => {
    const FILE = "https://files.slack.com/files-pri/T0000001-F0000002/file";
    const URL = "https://cdn.block-kit.dev/samples/dinner-table.b8f41094.jpg";
    const pair = [{ slack_file: { url: FILE } }, { image_url: URL }].map((source) => ({
      type: "image",
      ...source,
      alt_text: "A dinner table",
    }));
    const title = { type: "plain_text", text: "Dinner" };
    const container = { type: "container", title, child_blocks: pair };

    it.each<[string, Mount, number | undefined, [number, number]]>([
      ["a message of 432px", { blocks: pair }, 432, [432, 287]],
      ["a wide message", { blocks: pair }, 800, [600, 399]],
      ["a container in a wide message", { blocks: [container] }, 800, [454, 302]],
      ["the Home tab", { view: { type: "home", blocks: pair } }, 800, [600, 399]],
      ["a modal", { view: { type: "modal", title, blocks: pair } }, undefined, [464, 309]],
    ])("is as large in %s", async (_where, mount, blocksWidth, size) => {
      const page = await harness.open(
        { ...mount, slackFiles: { [FILE]: { url: URL } } },
        {
          viewport: { width: 1000, height: 1000 },
        },
      );
      if (blocksWidth)
        await page.addStyleTag({ content: `.sbk-blocks { width: ${blocksWidth}px }` });
      const sizes = await page.locator(".sbk-image__frame").evaluateAll((frames) =>
        frames.map((frame) => {
          const { width, height } = frame.getBoundingClientRect();
          return [Math.round(width), Math.round(height)];
        }),
      );
      expect(sizes).toEqual([size, size]);
    });
  });

  // The heights in the recordings: catalog/callout/callout, extra/fidelity/layout/outer-lines,
  // extra/fidelity/text-object/emoji-in-blocks, catalog/image/title and extra/modal/untitled-images.
  // Those are in steps of 1/128px, from a screen with two pixels per CSS pixel. A browser under test
  // lays out in 1/64px, so 275.992px is 275.984px here, as it is when the reference is drawn.
  describe("the size of an image", () => {
    const sample = (file: string) => ({
      type: "image",
      image_url: `https://cdn.block-kit.dev/samples/${file}`,
      alt_text: "A sample",
    });
    const KITTEN = sample("kitten-tree.6f72129c.jpg");
    const TACOS = sample("tacos.271c2dbf.jpg");
    const sizeOf = async (mount: object, blocksWidth?: number) => {
      const page = await harness.open(mount, { viewport: { width: 900, height: 700 } });
      if (blocksWidth)
        await page.addStyleTag({ content: `.sbk-blocks { width: ${blocksWidth}px }` });
      return page.locator(".sbk-image__frame").evaluate((el) => {
        const { width, height } = el.getBoundingClientRect();
        return { width, height };
      });
    };
    // Chromium drew the recordings; the others round a length to other fractions of a pixel.
    const within = engine === "chromium" ? 0.0005 : 0.03;

    it.each([
      [KITTEN, 294, 196],
      [KITTEN, 302, 201.328125],
      [KITTEN, 406, 270.65625],
      [KITTEN, 414, 275.984375],
      [KITTEN, 432, 287.984375],
      [TACOS, 320, 217.3125],
      [TACOS, 432, 293.375],
    ])("has Slack's size, for %o in a column of %dpx", async (image, width, height) => {
      const measured = await sizeOf({ blocks: [image] }, width);
      expect(measured.width).toBe(width);
      expect(Math.abs(measured.height - height)).toBeLessThan(within);
    });

    // extra/fidelity/image/tall-images, extra/home/tall-images and extra/modal/tall-images
    it.each([
      ["palm-tree.3fcaecef.jpg", [300, 400], [348, 463]],
      ["tacos.271c2dbf.jpg", [589, 400], [464, 314]],
      ["beagle.e3711bc4.jpg", [400, 400], [464, 464]],
      ["dinner-table.b8f41094.jpg", [600, 399], [464, 309]],
      ["mountain-lake.d12ac6fc.jpg", [400, 300], [400, 300]],
    ])(
      "of %s fits 600 x 400 on the Home tab, and 464 x 464 in a modal",
      async (file, home, modal) => {
        const blocks = [sample(file)];
        const title = { type: "plain_text", text: "Pets" };
        const views = [
          { type: "home", blocks },
          { type: "modal", title, blocks },
        ];
        const sizes = [];
        for (const view of views) {
          const page = await harness.open({ view }, { viewport: { width: 900, height: 700 } });
          const { width, height } = (await page.locator(".sbk-image__frame").boundingBox())!;
          sizes.push([Math.round(width), Math.round(height)]);
        }
        expect(sizes).toEqual([home, modal]);
      },
    );

    // The browser knows the sides, and draws the image, long before the last byte.
    describe("while it loads", () => {
      const samples = join(import.meta.dir, "../../../../fixtures/assets/samples");
      // Each test opens its own gate, once the browser has asked for the image.
      let asked = Promise.withResolvers<void>();
      let rest = Promise.withResolvers<void>();
      let server: ReturnType<typeof Bun.serve>;
      beforeAll(() => {
        server = Bun.serve({
          port: 0,
          async fetch(request) {
            const name = new URL(request.url).pathname.slice(1);
            const bytes = await Bun.file(join(samples, name)).bytes();
            const { promise } = rest;
            const body = new ReadableStream({
              async start(controller) {
                controller.enqueue(bytes.slice(0, bytes.length / 2));
                asked.resolve();
                await promise;
                controller.enqueue(bytes.slice(bytes.length / 2));
                controller.close();
              },
            });
            return new Response(body, {
              headers: { "content-type": "image/jpeg", "cache-control": "no-store" },
            });
          },
        });
      });
      beforeEach(() => {
        asked = Promise.withResolvers();
        rest = Promise.withResolvers();
      });
      afterAll(() => server.stop(true));

      const PALM = "palm-tree.3fcaecef.jpg";
      const DINNER = "dinner-table.b8f41094.jpg";
      const message = (image: object) => ({ blocks: [image] });
      const home = (image: object) => ({ view: { type: "home", blocks: [image] } });
      const modal = (image: object) => ({
        view: { type: "modal", title: { type: "plain_text", text: "Pets" }, blocks: [image] },
      });
      const open = async (mount: object, name: string, width = 900) => {
        const page = await harness.open(mount, { viewport: { width, height: 700 } });
        const url = `http://localhost:${server.port}/${name}`;
        await page.route(url, (route) => route.continue());
        return { page, url };
      };
      /** Notes every place and size the page draws the image at, from here on. */
      const watch = async (page: Page) => {
        await page.evaluate(() => {
          const seen: number[][] = [];
          Object.assign(window, { seen });
          const look = () => {
            const frame = document.querySelector(".sbk-image__frame")?.getBoundingClientRect();
            const now = frame && [frame.x, frame.width, frame.height];
            if (now && now[2]! > 0 && String(now) !== String(seen.at(-1))) seen.push(now);
            requestAnimationFrame(look);
          };
          look();
        });
        return () => page.evaluate(() => (window as unknown as { seen: number[][] }).seen);
      };
      /** Draws `mount` and waits until half of its image has come. */
      const drawHalf = async (page: Page, mount: object) => {
        await page.evaluate((next) => window.mountBlockKit(next), mount);
        await asked.promise;
        expect(await page.evaluate(() => document.querySelector("img")!.complete)).toBe(false);
      };
      /** Whether the image has come, and the frame around it has its size: Slack's, as here. */
      const drawn = (page: Page) => async () =>
        page.evaluate(() => {
          const { width, height } = document
            .querySelector(".sbk-image__frame")!
            .getBoundingClientRect();
          return {
            complete: document.querySelector("img")!.complete,
            size: [Math.round(width), Math.round(height)],
          };
        });

      it("keeps the size of a tall image when its address changes", async () => {
        const { page, url } = await open(message(sample(PALM)), PALM);
        const seen = await watch(page);
        await drawHalf(page, message({ ...sample(PALM), image_url: url }));
        const half = () =>
          page.evaluate((url) => {
            const { currentSrc, naturalWidth, complete } = document.querySelector("img")!;
            return currentSrc === url && naturalWidth > 0 && !complete;
          }, url);
        // Firefox and WebKit keep the old image, or none, until the new one is complete.
        if (engine === "chromium") await becomes(half, true);
        await settle(page);
        rest.resolve();
        await becomes(drawn(page), { complete: true, size: [300, 400] });
        await settle(page);
        const sizes = (await seen()).map(([, ...size]) => size.map(Math.round));
        expect(sizes.filter((size) => String(size) !== "300,400")).toEqual([]);
      });

      it.each([
        ["a tall image in a message", message, PALM, false, [300, 400]],
        ["a tall image on the Home tab", home, PALM, false, [300, 400]],
        ["a tall image in a modal", modal, PALM, false, [348, 463]],
        ["a landscape file in a message", message, DINNER, true, [556, 370]],
        ["a landscape file on the Home tab", home, DINNER, true, [600, 399]],
        ["a landscape file in a modal", modal, DINNER, true, [464, 309]],
      ] as const)("keeps the size and place of %s", async (_, mount, name, isFile, size) => {
        const { page, url } = await open({ blocks: [] }, name);
        const seen = await watch(page);
        const image = isFile
          ? { type: "image", slack_file: { id: "F1" }, alt_text: "A sample" }
          : { ...sample(name), image_url: url };
        await drawHalf(page, { ...mount(image), slackFiles: { F1: { url } } });
        // WebKit draws an image once it is complete.
        if (engine !== "webkit") await becomes(async () => (await seen()).length > 0, true);
        rest.resolve();
        await becomes(drawn(page), { complete: true, size: [...size] });
        await settle(page);
        const all = await seen();
        const last = all.at(-1)!;
        // The browser's own height isn't in whole pixels, and Slack's 463 is a pixel under it, or in
        // Firefox 1.017.
        for (const now of all)
          now.forEach((value, i) => expect(Math.abs(value - last[i]!)).toBeLessThan(1.05));
      });

      it("leaves the frame as high as the image, once loaded in a narrow modal", async () => {
        const { page, url } = await open({ blocks: [] }, PALM, 340);
        await drawHalf(page, modal({ ...sample(PALM), image_url: url }));
        rest.resolve();
        const heights = () =>
          page.evaluate(() => {
            const [frame, image] = [".sbk-image__frame", ".sbk-image__img"].map(
              (selector) => document.querySelector(selector)!.getBoundingClientRect().height,
            );
            return { image: Math.floor(image!), frameIsHigherBy: frame! - image! };
          });
        await becomes(heights, { image: 388, frameIsHigherBy: 0 });
      });
    });
  });

  // catalog/container/with-image, with the pointer on the image
  describe("the alt text of an image in a container of a message", () => {
    it("shows in a tooltip centered above the image, and not over its buttons", async () => {
      const page = await harness.open(await fixture("catalog/container/with-image"));
      const frame = page.locator(".sbk-image__frame");
      await frame.hover();
      const tip = page.getByRole("tooltip");
      await tip.waitFor();
      const [image, bubble] = [(await frame.boundingBox())!, (await tip.boundingBox())!];
      expect(await tip.textContent()).toBe("A sample landscape image");
      expect(Math.round(image.y - (bubble.y + bubble.height))).toBe(8);
      const center = (box: { x: number; width: number }) => box.x + box.width / 2;
      expect(Math.abs(center(image) - center(bubble))).toBeLessThanOrEqual(1);
      await page.getByLabel("More actions", { exact: true }).hover();
      await tip.filter({ hasText: "More actions" }).waitFor();
      expect(await tip.count()).toBe(1);
    });
  });

  describe("images in a view", () => {
    const picture = {
      type: "image",
      image_url: "https://cdn.block-kit.dev/samples/kitten-tree.6f72129c.jpg",
      alt_text: "A kitten in a tree",
    };
    const link = { type: "section", text: { type: "mrkdwn", text: "<https://example.com|Notes>" } };
    const caption = { type: "context", elements: [{ type: "mrkdwn", text: "Seen today" }] };
    const container = {
      type: "container",
      title: { type: "plain_text", text: "Pets" },
      child_blocks: [picture, caption],
    };
    const box = (page: Page, selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const { left, right, bottom, top } = el.getBoundingClientRect();
          return { left, right, bottom, top };
        });

    // Slack's Home tab cuts an image off at its edge, and with it the buttons at the image's end
    // (extra/home/common-blocks).
    it.each([360, 520])(
      "leaves an image's buttons at its end, out of sight on a Home tab %ipx wide",
      async (width) => {
        const page = await harness.open(
          { view: { type: "home", blocks: [picture] } },
          { viewport: { width, height: 700 } },
        );
        const image = await box(page, ".sbk-image__frame");
        const buttons = await box(page, ".sbk-hover-actions--image");
        expect(Math.round(image.right - image.left)).toBe(600);
        expect(Math.round(image.right - buttons.right)).toBe(10);
        expect(buttons.left).toBeGreaterThan(width);
      },
    );

    // In Slack the box that cuts the image off scrolls to a button that gets the focus: the container's
    // content by all it hides, and the frame of Block Kit Builder's Home tab (read there with real Tab
    // presses, 25 December 2026).
    it.each([
      ["the Home tab", [picture, link], ".sbk-home"],
      ["a container on the Home tab", [container, link], ".sbk-container"],
    ])("scrolls to the image's buttons when Tab reaches them in %s", async (_, blocks, edge) => {
      const page = await harness.open(
        { view: { type: "home", blocks } },
        { viewport: { width: 360, height: 700 } },
      );
      const cut = await box(page, edge);
      const heading = await box(page, ".sbk-home__menu");
      for (const name of ["Open in new window", "More actions"]) {
        await tabTo(page, `[aria-label="${name}"]`, 1);
        const button = page.getByLabel(name, { exact: true });
        const inSight = () =>
          button.evaluate((el, cut) => {
            const { left, right } = el.getBoundingClientRect();
            return left >= cut.left && right <= cut.right;
          }, cut);
        await becomes(inSight, true);
      }
      // Neither the tab's own row nor the page moves.
      expect(await box(page, ".sbk-home__menu")).toEqual(heading);
      expect(await page.evaluate(() => scrollX)).toBe(0);
    });

    it("scrolls the Home tab back once the focus is on a block at its start", async () => {
      const page = await harness.open(
        { view: { type: "home", blocks: [picture, link] } },
        { viewport: { width: 360, height: 700 } },
      );
      const before = await box(page, ".sbk-image__frame");
      await tabTo(page, '[aria-label="More actions"]', 2);
      const left = async () => (await box(page, ".sbk-image__frame")).left;
      await becomes(async () => (await left()) < before.left, true);
      await tabTo(page, ".sbk-section a", 1);
      await becomes(left, before.left);
    });

    /** Focuses the image's menu button and waits for the scroll, which WebKit does a while later. */
    const scrollToMenu = async (page: Page, scroller: string) => {
      await page.getByLabel("More actions", { exact: true }).first().focus();
      await page.waitForFunction(
        (selector) => Math.abs(document.querySelector(selector)!.scrollLeft) > 100,
        scroller,
      );
    };
    const TAB = ".sbk-home__content";
    /** Waits until the tab is back at its start; one that stays scrolled fails the test. */
    const tabIsBack = (page: Page) =>
      page.waitForFunction((selector) => document.querySelector(selector)!.scrollLeft === 0, TAB, {
        timeout: 5_000,
      });

    // Nothing else could: there is no scrollbar, and a wheel or a finger doesn't move the tab.
    describe.each(["ltr", "rtl"])(
      "on a narrow Home tab, %s, scrolled to an image's buttons",
      (dir) => {
        const scrolled = async () => {
          const page = await harness.open(
            { view: { type: "home", blocks: [picture, caption] } },
            { viewport: { width: 360, height: 700 } },
          );
          await page.evaluate((value) => void (document.documentElement.dir = value), dir);
          const start = (await box(page, ".sbk-image__frame")).left;
          await scrollToMenu(page, TAB);
          const left = async () => (await box(page, ".sbk-image__frame")).left;
          return { page, start, left };
        };
        const settled = (page: Page) => page.waitForTimeout(100);

        it("goes back when a click takes the focus away", async () => {
          const { page, start, left } = await scrolled();
          await page.mouse.click(180, 600);
          await tabIsBack(page);
          expect(await left()).toBe(start);
        });

        it("goes back when the button loses the focus without a click", async () => {
          const { page, start, left } = await scrolled();
          await page.evaluate(() => (document.activeElement as HTMLElement).blur());
          await tabIsBack(page);
          expect(await left()).toBe(start);
        });

        it("stays while the button's menu is open and when Escape closes that", async () => {
          const { page, left } = await scrolled();
          const there = await left();
          await page.keyboard.press("Enter");
          await page.getByRole("menu").waitFor();
          await settled(page);
          expect(await left()).toBe(there);
          await page.keyboard.press("Escape");
          await settled(page);
          expect(await left()).toBe(there);
        });

        const openMenu = async (page: Page) => {
          await page.keyboard.press("Enter");
          await page.getByRole("menu").waitFor();
        };

        it("goes back when a click elsewhere closes the button's menu", async () => {
          const { page, start, left } = await scrolled();
          await openMenu(page);
          await page.mouse.click(180, 600);
          await tabIsBack(page);
          expect(await page.getByRole("menu").count()).toBe(0);
          expect(await left()).toBe(start);
        });

        it("stays when an item of the menu is chosen, which gives the button the focus", async () => {
          const { page, left } = await scrolled();
          const there = await left();
          await openMenu(page);
          await page.getByRole("menuitem", { name: "Copy link" }).click();
          await settled(page);
          expect(await page.getByRole("menu").count()).toBe(0);
          expect(await left()).toBe(there);
        });

        // Safari takes the focus away on pressing a button and gives it to none.
        it("stays until the mouse is up, so a click on a button still counts", async () => {
          const { page, left } = await scrolled();
          const there = await left();
          await page.evaluate(() =>
            addEventListener("mousedown", (e) => {
              e.preventDefault();
              (document.activeElement as HTMLElement).blur();
            }),
          );
          await page.getByLabel("More actions", { exact: true }).hover();
          await page.mouse.down();
          await settled(page);
          expect(await left()).toBe(there);
          await page.mouse.up();
          await page.getByRole("menu").waitFor();
        });
      },
    );

    // `views.publish` can take an image away while its menu is open. The other one keeps the tab wide.
    it("puts a narrow Home tab back when the button disappears while its menu is open", async () => {
      const [first, second] = ["first", "second"].map((block_id) => ({ ...picture, block_id }));
      const home = (...blocks: object[]) => ({ view: { type: "home", blocks } });
      const page = await harness.open(home(first!, second!), {
        viewport: { width: 360, height: 700 },
      });
      const image = page.locator(".sbk-image__frame").last();
      const left = () => image.evaluate((el) => el.getBoundingClientRect().left);
      const start = await left();
      await scrollToMenu(page, TAB);
      await page.keyboard.press("Enter");
      await page.getByRole("menu").waitFor();
      expect(await left()).toBeLessThan(start);
      await page.evaluate((mount) => window.mountBlockKit(mount), home(second!));
      await tabIsBack(page);
      expect(await page.locator(".sbk-image__frame").count()).toBe(1);
      expect(await page.getByRole("menu").count()).toBe(0);
      expect(await left()).toBe(start);
    });

    it("keeps a container on the Home tab scrolled when the focus leaves it, as Slack does", async () => {
      const page = await harness.open(
        { view: { type: "home", blocks: [container] } },
        { viewport: { width: 360, height: 700 } },
      );
      const start = (await box(page, ".sbk-image__frame")).left;
      await scrollToMenu(page, ".sbk-container__body");
      const there = (await box(page, ".sbk-image__frame")).left;
      expect(there).toBeLessThan(start);
      await page.mouse.click(180, 600);
      await page.waitForTimeout(100);
      expect((await box(page, ".sbk-image__frame")).left).toBe(there);
    });

    it("keeps the buttons 10px from the edge of an image that fits", async () => {
      const lake = {
        ...picture,
        image_url: "https://cdn.block-kit.dev/samples/mountain-lake.d12ac6fc.jpg",
      };
      const page = await harness.open({ view: { type: "home", blocks: [lake] } });
      const image = await box(page, ".sbk-image__frame");
      const buttons = await box(page, ".sbk-hover-actions--image");
      expect(Math.round(image.right - image.left)).toBe(400);
      expect(Math.round(image.right - buttons.right)).toBe(10);
    });

    it("draws an image and a context block in a container of a modal as in a message", async () => {
      const measure = async (mount: object) => {
        const page = await harness.open(mount, { viewport: { width: 520, height: 700 } });
        const [body, image, text] = [
          await box(page, ".sbk-container__body"),
          await box(page, ".sbk-image__frame"),
          await box(page, ".sbk-context"),
        ];
        return {
          fits: image.right <= body.right,
          above: Math.round(image.top - body.top),
          between: Math.round(text.top - image.bottom),
        };
      };
      const view = {
        type: "modal",
        title: { type: "plain_text", text: "Pets" },
        blocks: [container],
      };
      const message = await measure({ blocks: [container] });
      expect(message.fits).toBe(true);
      expect(await measure({ view })).toEqual(message);
    });

    // extra/modal/small-images
    it("centers an image smaller than the modal, at its own size", async () => {
      const lake = "https://cdn.block-kit.dev/samples/mountain-lake.d12ac6fc.jpg";
      const page = await harness.open({
        view: {
          type: "modal",
          title: { type: "plain_text", text: "Pets" },
          blocks: [{ ...picture, image_url: lake }],
        },
      });
      const blocks = await box(page, ".sbk-modal .sbk-image");
      const image = await box(page, ".sbk-image__frame");
      expect(Math.round(image.right - image.left)).toBe(400);
      expect(image.left - blocks.left).toBeGreaterThan(1);
      expect(image.left - blocks.left).toBeCloseTo(blocks.right - image.right, 1);
    });

    // extra/home/container-media
    // extra/modal/untitled-images
    it("draws an image 464px wide in the 472px of a modal that doesn't scroll", async () => {
      const page = await harness.open(
        {
          view: {
            type: "modal",
            title: { type: "plain_text", text: "Pets" },
            blocks: [picture],
          },
        },
        { viewport: { width: 520, height: 700 } },
      );
      const all = await box(page, ".sbk-modal .sbk-image");
      const image = await box(page, ".sbk-image__frame");
      expect(Math.round(all.right - all.left)).toBe(472);
      expect(Math.round(image.right - image.left)).toBe(464);
      expect(Math.round(image.left - all.left)).toBe(4);
    });

    describe("buttons on an image narrower than they are", () => {
      const bot = {
        ...picture,
        image_url: "https://cdn.block-kit.dev/samples/bot-avatar.3d9f1d46.png",
      };
      const boxed = (type: string) => ({
        type,
        ...(type === "container" ? { title: { type: "plain_text", text: "Pets" } } : {}),
        child_blocks: [bot],
      });
      const modal = { type: "modal", title: { type: "plain_text", text: "Pets" }, blocks: [bot] };
      /** The buttons' left edge from the image's, and whether each button can be clicked. */
      const measure = async (mount: object) => {
        const page = await harness.open(mount, { viewport: { width: 520, height: 700 } });
        await page.hover(".sbk-image__frame");
        await settle(page);
        const image = await box(page, ".sbk-image__frame");
        const buttons = await box(page, ".sbk-hover-actions--image");
        return {
          left: Math.round(buttons.left - image.left),
          clickable: await page.locator(".sbk-hover-actions--image > *").evaluateAll((els) =>
            els.map((el) => {
              const { left, right, top, bottom } = el.getBoundingClientRect();
              const y = (top + bottom) / 2;
              return [left + 2, right - 2].every((x) =>
                el.contains(document.elementFromPoint(x, y)),
              );
            }),
          ),
        };
      };

      // As Slack places them (extra/modal/small-images): 72px wide, 10px from the image's end.
      it.each([
        ["a message", { blocks: [bot] }],
        ["a modal", { view: modal }],
      ])("stick out to the left in %s", async (_, mount) => {
        expect(await measure(mount)).toEqual({ left: -42, clickable: [true, true] });
      });

      // extra/fidelity/container/images, extra/home/container-images: the same place, and the container
      // cuts off what is more than its 12px beside the image: most of Open in new window.
      it.each([
        ["a container", { blocks: [boxed("container")] }],
        ["a container on the Home tab", { view: { type: "home", blocks: [boxed("container")] } }],
        // Not recorded for an image this small; the buttons are at that place in every recording.
        ["a callout", { blocks: [boxed("callout")] }],
        ["the Home tab", { view: { type: "home", blocks: [bot] } }],
      ])("stick out to the left and are cut off in %s, as in Slack", async (_, mount) => {
        expect(await measure(mount)).toEqual({ left: -42, clickable: [false, true] });
      });

      it("can be reached with the keyboard where a container cuts them off", async () => {
        const page = await harness.open({ blocks: [boxed("container")] });
        const before = await box(page, ".sbk-image__frame");
        const button = page.getByLabel("Open in new window");
        await button.focus();
        expect(await button.evaluate((el) => el === document.activeElement)).toBe(true);
        // The browser doesn't scroll the container's content aside for it.
        expect(await box(page, ".sbk-image__frame")).toEqual(before);
      });
    });

    it("cuts an image off at the edge of its container on the Home tab, with its buttons", async () => {
      const page = await harness.open(
        { view: { type: "home", blocks: [container] } },
        { viewport: { width: 520, height: 700 } },
      );
      const body = await box(page, ".sbk-container__body");
      const image = await box(page, ".sbk-image__frame");
      expect(Math.round(image.right - image.left)).toBe(600);
      expect(Math.round(image.left - body.left)).toBe(12);
      const buttons = await box(page, ".sbk-hover-actions--image");
      expect(Math.round(image.right - buttons.right)).toBe(10);
      expect(buttons.left).toBeGreaterThan(body.right);
    });
  });

  // extra/modal/more-blocks: in Block Kit Builder's modal, with 464px for its blocks, 440 x 346.13.
  describe.each(["modal", "home"])("a video in a view (%s)", (type) => {
    const frame = async (css = "") => {
      const video = {
        type: "video",
        title: plain("A video"),
        alt_text: "A video",
        video_url: "https://example.com/embed/video",
        thumbnail_url: "https://cdn.block-kit.dev/samples/warning-icon.491cc33b.png",
      };
      const page = await harness.open({ view: { type, title: plain("Title"), blocks: [video] } });
      await page.addStyleTag({ content: `.sbk-blocks, .sbk-block { width: 464px } ${css}` });
      const { width, height } = (await page.locator(".sbk-video__frame").boundingBox())!;
      return [width, Math.round(height * 10) / 10];
    };

    it("is as wide as the view less 24px", async () => {
      expect(await frame()).toEqual([440, 346.1]);
    });

    it("takes the size an app gives it", async () => {
      expect(await frame(".sbk-video__frame { width: 240px; aspect-ratio: 16 / 9 }")).toEqual([
        240, 135,
      ]);
    });
  });
});
