// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { join } from "node:path";
import { PNG } from "pngjs";
import { createRenderer, type Renderer } from "./renderer";
import { stubLibrary } from "./stubLibrary";
import { FIXTURES, PACKAGE } from "../paths";

const fixture = (name: string) => Bun.file(join(FIXTURES, `${name}.json`)).text();
const approval = await fixture("message/approval");

let renderer: Renderer;
beforeAll(async () => {
  renderer = await createRenderer(PACKAGE);
});
afterAll(() => renderer.close());

describe("renderer", () => {
  it("renders a message 600px wide", async () => {
    const { width, height } = PNG.sync.read(await renderer.render(approval, "light"));
    expect(width).toBe(600);
    expect(height).toBeGreaterThan(100);
  });

  it("renders the same payload to the same bytes every time", async () => {
    const first = await renderer.render(approval, "light");
    const second = await renderer.render(approval, "light");
    expect(Buffer.compare(first, second)).toBe(0);
  });

  it("renders the dark theme on Slack's dark background", async () => {
    const png = PNG.sync.read(await renderer.render(approval, "dark"));
    // Bottom-right corner: below the last block and right of any text, so always background.
    const i = ((png.height - 2) * png.width + (png.width - 2)) * 4;
    expect([...png.data.subarray(i, i + 3)]).toEqual([0x1a, 0x1d, 0x21]);
  });

  it("keeps the light theme light on a system set to dark mode", async () => {
    const dark = await createRenderer(PACKAGE, {
      systemColorScheme: "dark",
    });
    try {
      const png = PNG.sync.read(await dark.render(approval, "light"));
      const i = ((png.height - 2) * png.width + (png.width - 2)) * 4;
      expect([...png.data.subarray(i, i + 3)]).toEqual([0xff, 0xff, 0xff]);
    } finally {
      await dark.close();
    }
  });

  // A renderer draws one payload after another. Each `leave` block leaves something in the page that
  // the next render could pick up, and the `look` block draws whatever it finds.
  describe("after a render that left something behind", () => {
    const LEAVE: Record<string, string> = {
      "a stylesheet": `document.head.append(Object.assign(document.createElement("style"), { textContent: "#sbk-render { background: red }" }))`,
      "an inline style on the body": `document.body.style.zoom = "2"`,
      "a theme on <html>": `document.documentElement.dataset.theme = "dark"`,
      "focus in a field": `document.body.appendChild(document.createElement("input")).focus()`,
      "an open popover": `document.body.append(Object.assign(document.createElement("div"), { role: "dialog", textContent: "Open" }))`,
      // Taking the screenshot scrolls back to the top, so one scroll wouldn't outlive it.
      "a page that keeps scrolling": `document.body.style.height = "5000px"; setInterval(() => window.scrollTo(0, 3000), 1)`,
      "a running timer": `setInterval(() => { document.getElementById("sbk-render").style.background = "red" }, 1)`,
      "a listener on the document": `document.addEventListener("look", () => { window.heard = true })`,
      "a value kept by a module": `kept = "kept"`,
      "a font that failed to load": `const font = new FontFace("Late", "url(data:,)"); font.load().catch(() => {}); document.fonts.add(font)`,
    };
    const LOOK = `
      const [{ leave }] = blocks;
      useEffect(() => {
        const plant = { ${Object.entries(LEAVE)
          .map(([what, code]) => `${JSON.stringify(what)}() { ${code} }`)
          .join(",")} }[leave];
        plant?.();
      }, []);
      if (leave) return h("p", null, "leaves " + leave);
      document.dispatchEvent(new Event("look"));
      return h("pre", null, JSON.stringify({
        kept,
        theme: document.documentElement.dataset.theme,
        focused: document.activeElement?.tagName,
        dialogs: document.querySelectorAll("[role=dialog]").length,
        scrolled: window.scrollY,
        heard: window.heard,
      }, null, 1));`;
    const look = JSON.stringify([{ type: "look" }]);
    let library: string;
    let untouched: Buffer;
    beforeAll(async () => {
      library = await stubLibrary(LOOK);
      const fresh = await createRenderer(library);
      untouched = await fresh.render(look, "light");
      await fresh.close();
    });

    it.each(Object.keys(LEAVE))("draws the next payload without %s", async (what) => {
      const leaving = JSON.stringify([{ type: "leave", leave: what }]);
      const stub = await createRenderer(library);
      try {
        // The failed font fails its own render, and only its own.
        const error = await stub.render(leaving, "light").then(
          () => undefined,
          (err: Error) => err.message,
        );
        expect(error).toBe(
          what === "a font that failed to load" ? "Fonts failed to load: Late" : undefined,
        );
        expect(Buffer.compare(await stub.render(look, "light"), untouched)).toBe(0);
      } finally {
        await stub.close();
      }
    });
  });

  it.each(["provider", "html"] as const)(
    "draws a light render after a dark one as if it came first, with the theme set through the %s",
    async (themeVia) => {
      const [used, fresh] = await Promise.all([
        createRenderer(PACKAGE, { themeVia }),
        createRenderer(PACKAGE, { themeVia }),
      ]);
      try {
        await used.render(approval, "dark");
        const after = await used.render(approval, "light");
        expect(Buffer.compare(after, await fresh.render(approval, "light"))).toBe(0);
      } finally {
        await Promise.all([used.close(), fresh.close()]);
      }
    },
    30_000,
  );

  it("lets nothing a payload draws reach the network, other than to read an image's size", async () => {
    const asked: string[] = [];
    const outside = Bun.serve({
      port: 0,
      fetch(req) {
        asked.push(`${req.headers.get("sec-fetch-dest")} ${new URL(req.url).pathname}`);
        return new Response("<p>outside</p>", { headers: { "content-type": "text/html" } });
      },
    });
    // `localhost` is another site than the renderer's own 127.0.0.1, so its frame gets a process of
    // its own.
    const url = `http://localhost:${outside.port}`;
    const library = await stubLibrary(`
      useEffect(() => {
        fetch("${url}/fetch", { mode: "no-cors" }).catch(() => {});
        document.head.append(Object.assign(document.createElement("script"), { src: "${url}/script" }));
        document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "${url}/style" }));
      }, []);
      return h("div", null, h("iframe", { src: "${url}/frame" }), h("p", null, "drawn"));`);
    const stub = await createRenderer(library);
    try {
      await stub.render(JSON.stringify([{ type: "outside" }]), "light");
      // A second render, so anything the first one asked for had time to arrive.
      await stub.render(JSON.stringify([{ type: "outside" }]), "light");
      expect(asked).toEqual([]);
    } finally {
      await stub.close();
      await outside.stop(true);
    }
  }, 30_000);

  describe("remote images", () => {
    // A solid red image of any size, so a render can show whether the real pixels got through.
    // `/changing` is 400x100 the first time it's asked for and 100x400 after that.
    const hits = new Map<string, number>();
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const path = new URL(req.url).pathname.slice(1);
        const hit = (hits.get(path) ?? 0) + 1;
        hits.set(path, hit);
        const size = path === "changing" ? (hit === 1 ? "400x100" : "100x400") : path;
        const [width, height] = size.split("x").map(Number);
        const image = new PNG({ width, height });
        for (let i = 0; i < image.data.length; i += 4) image.data.set([255, 0, 0, 255], i);
        return new Response(new Uint8Array(PNG.sync.write(image)), {
          headers: { "content-type": "image/png" },
        });
      },
    });
    afterAll(() => server.stop());
    const imageBlock = (size: string) =>
      JSON.stringify([{ type: "image", image_url: `${server.url}${size}`, alt_text: "red" }]);

    it("never shows them: a placeholder takes their place", async () => {
      const png = PNG.sync.read(await renderer.render(imageBlock("200x100"), "light"));
      let red = 0;
      for (let i = 0; i < png.data.length; i += 4) {
        if (png.data[i]! > 200 && png.data[i + 1]! < 60 && png.data[i + 2]! < 60) red++;
      }
      expect(red).toBe(0);
    });

    it("shows emoji as themselves: the library draws them from a fixed set, not the payload", async () => {
      const tada = JSON.stringify([{ type: "section", text: { type: "mrkdwn", text: ":tada:" } }]);
      const png = PNG.sync.read(await renderer.render(tada, "light"));
      // Text is near-black and placeholders are gray: only the emoji has saturated colors.
      let colorful = 0;
      for (let i = 0; i < png.data.length; i += 4) {
        const [r, g, b] = [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!];
        if (Math.max(r, g, b) - Math.min(r, g, b) > 100) colorful++;
      }
      expect(colorful).toBeGreaterThan(50);
    });

    it("keeps their size, so the layout is the same as with the real image", async () => {
      const wide = PNG.sync.read(await renderer.render(imageBlock("400x100"), "light"));
      const tall = PNG.sync.read(await renderer.render(imageBlock("100x400"), "light"));
      expect(tall.height - wide.height).toBeGreaterThan(200);
    });

    // Every renderer in a process gets the same answer for a URL (compare.ts renders the base and
    // the head with two of them), however the server's answer changes in between.
    it("gives two renderers the same answer, fetched once", async () => {
      const other = await createRenderer(PACKAGE);
      try {
        const first = await renderer.render(imageBlock("changing"), "light");
        const second = await other.render(imageBlock("changing"), "light");
        expect(hits.get("changing")).toBe(1);
        expect(Buffer.compare(first, second)).toBe(0);
        // Both lay out the size the server sent, as an image of that size does.
        const wide = await renderer.render(imageBlock("400x100"), "light");
        expect(Buffer.compare(first, wide)).toBe(0);
      } finally {
        await other.close();
      }
    });
  });
});
