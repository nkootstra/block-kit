// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import { inflateSync } from "node:zlib";
import type { Page } from "playwright";
import { settle, type Mount } from "./harness";
import { fixture, inEachEngine, option, plain } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

/** The page as a browser prints it by default, without backgrounds: its pictures and fill colors. */
async function printed(page: Page) {
  const pdf = Buffer.from(await page.pdf({ printBackground: false }));
  const raw = pdf.toString("latin1");
  const drawn = [...raw.matchAll(/stream\r?\n/g)].map(({ index, 0: { length } }) => {
    try {
      return inflateSync(pdf.subarray(index + length)).toString("latin1");
    } catch {
      return "";
    }
  });
  const fills = drawn.join("\n").matchAll(/([\d.]+) ([\d.]+) ([\d.]+) rg\b/g);
  return {
    pictures: [...raw.matchAll(/\/Subtype \/Image\s+\/Width (\d+)\s+\/Height (\d+)/g)].map(
      ([, width, height]) => `${width}x${height}`,
    ),
    colors: new Set([...fills].map(([, ...rgb]) => rgb.map((c) => Math.round(+c! * 255)).join())),
  };
}

inEachEngine((engine, harness) => {
  // A browser leaves backgrounds out when it prints, unless the reader asks for them. These carry
  // content: a photo, which option is checked, where an item starts, which line is whose.
  describe("what a print keeps of backgrounds", () => {
    const image = {
      type: "image",
      image_url: "https://cdn.block-kit.dev/samples/mountain-lake.d12ac6fc.jpg",
      alt_text: "A mountain lake",
    };
    const title = plain("Lake");
    const checkboxes: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "checkboxes",
              action_id: "c",
              options: [option("Alpha"), option("Bravo")],
              initial_options: [option("Alpha")],
            },
          ],
        },
      ],
    };
    const list = {
      type: "rich_text_list",
      style: "bullet",
      elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "One" }] }],
    };
    const bullets: Mount = { blocks: [{ type: "rich_text", elements: [list] }] };
    const typedBullets: Mount = {
      blocks: [
        {
          type: "input",
          label: plain("Notes"),
          element: {
            type: "rich_text_input",
            action_id: "r",
            initial_value: { type: "rich_text", elements: [list] },
          },
        },
      ],
    };
    const cutTable: Mount = {
      blocks: [
        {
          type: "table",
          rows: Array.from({ length: 11 }, (_, i) => [{ type: "raw_text", text: `Row ${i}` }]),
        },
      ],
    };
    const chart = () => fixture("catalog/data-visualization/area-multi-series");

    // Only Chromium prints to a file.
    if (engine === "chromium") {
      it.each<[string, Mount]>([
        ["a message", { blocks: [image] }],
        ["a container", { blocks: [{ type: "container", title, child_blocks: [image] }] }],
        ["the Home tab", { view: { type: "home", blocks: [image] } }],
        ["a modal", { view: { type: "modal", title, blocks: [image] } }],
      ])("prints the photo of an image block in %s", async (_where, mount) => {
        const page = await harness.open(mount);
        // The sample's own size: a modal's shadow is a picture in the file, too.
        expect((await printed(page)).pictures.filter((size) => size === "400x300")).toHaveLength(1);
      });

      it("prints the blue of a checked checkbox, under its white mark", async () => {
        const page = await harness.open(checkboxes);
        expect((await printed(page)).colors).toContain("18,100,163");
      });

      it.each([
        ["a list", bullets, ".sbk-rich-list__item"],
        ["a rich text field", typedBullets, ".sbk-rich-text-input__editor li"],
      ])("prints the bullets of %s", async (_where, mount, item) => {
        const page = await harness.open(mount);
        // A color of their own tells them from the text.
        await page.addStyleTag({
          content: `${item}::before { color: rgb(10, 200, 30) !important }`,
        });
        expect((await printed(page)).colors).toContain("10,200,30");
      });

      // The browser darkens a dark theme's light text for white paper, but not text it was asked to
      // print as it is, and that wish reaches an element from the one around it.
      it("darkens the text in place of a missing image in the dark theme", async () => {
        const missing = { type: "image", slack_file: { id: "F0123456789" }, alt_text: "A lake" };
        const page = await harness.open({ blocks: [missing], theme: "dark" });
        const onScreen = await page
          .getByText("Slack file image unavailable")
          .evaluate((el) => getComputedStyle(el).color.match(/\d+/g)!.slice(0, 3).join());
        const { colors } = await printed(page);
        expect(colors.size).toBeGreaterThan(0);
        expect(colors).not.toContain(onScreen);
      });

      it("prints the button of a cut table, so a reader sees that rows are missing", async () => {
        const page = await harness.open(cutTable);
        // A color of its own tells it from the text.
        await page.addStyleTag({
          content: ".sbk-table__open { background: rgb(10, 200, 30) !important }",
        });
        expect((await printed(page)).colors).toContain("10,200,30");
      });

      it("prints the colors of a chart's legend", async () => {
        const page = await harness.open(await chart());
        // The drawing prints anyway: without it, only the legend has the colors.
        await page.addStyleTag({ content: ".sbk-chart { visibility: hidden }" });
        const dots = await page
          .locator(".sbk-dataviz__legend-dot")
          .evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
        const { colors } = await printed(page);
        expect(dots).toHaveLength(2);
        for (const dot of dots) expect(colors).toContain(dot.match(/\d+/g)!.slice(0, 3).join());
      });
    }

    it.each<[string, () => Mount | Promise<Mount>, string, string | null]>([
      ["an image block's photo", () => ({ blocks: [image] }), ".sbk-image__frame", null],
      ["a checked checkbox", () => checkboxes, ".sbk-checkboxes__input:checked", null],
      ["a bullet", () => bullets, ".sbk-rich-list__item", "::before"],
      ["a typed bullet", () => typedBullets, ".sbk-rich-text-input__editor li", "::before"],
      ["a chart's legend", chart, ".sbk-dataviz__legend-dot", null],
      [
        "an attachment's color bar",
        () => ({ attachments: [{ color: "danger", text: "5xx responses" }] }),
        ".sbk-attachment__bar",
        null,
      ],
    ])("asks the browser to print %s", async (_what, mount, selector, pseudo) => {
      const page = await harness.open(await mount());
      const adjust = await page
        .locator(selector)
        .first()
        .evaluate((el, pseudo) => {
          const style = getComputedStyle(el, pseudo);
          return (
            style.getPropertyValue("print-color-adjust") ||
            style.getPropertyValue("-webkit-print-color-adjust")
          );
        }, pseudo);
      expect(adjust).toBe("exact");
    });

    it("prints every block of an attachment, and no Show more button", async () => {
      const section = (i: number) => ({
        type: "section",
        text: { type: "mrkdwn", text: `Block ${i}` },
      });
      const page = await harness.open({
        attachments: [{ blocks: [1, 2, 3, 4, 5, 6, 7, 8].map(section) }],
      });
      const seen = () =>
        page
          .locator(".sbk-block, .sbk-show-more")
          .evaluateAll((els) =>
            els.filter((el) => el.getClientRects().length > 0).map((el) => el.textContent),
          );
      const blocks = (count: number) => Array.from({ length: count }, (_, i) => `Block ${i + 1}`);
      expect(await seen()).toEqual([...blocks(5), "Show more"]);
      await page.emulateMedia({ media: "print" });
      expect(await seen()).toEqual(blocks(8));
    });

    it("prints all of a cut text, once, and no Show more button", async () => {
      const text = `${"Deployed to every region. ".repeat(14)}*All of it is done.*`;
      const page = await harness.open({
        attachments: [{ blocks: [{ type: "section", text: { type: "mrkdwn", text } }] }],
      });
      const seen = () => page.locator(".sbk-section").innerText();
      expect(await seen()).toMatch(/…\s*Show more$/);
      await page.emulateMedia({ media: "print" });
      expect(await seen()).toBe(text.replaceAll("*", ""));
    });

    it("prints all of a task's cut details, as they are once opened", async () => {
      const section = (text: string) => ({
        type: "rich_text_section",
        elements: [{ type: "text", text }],
      });
      const list = {
        type: "rich_text_list",
        style: "ordered",
        elements: ["One", "Two", "Three", "Four"].map(section),
      };
      const details = { type: "rich_text", elements: [list, list, section("The end")] };
      const page = await harness.open({
        blocks: [{ type: "task_card", task_id: "1", title: "Task", status: "complete", details }],
      });
      await page.getByRole("button", { name: "Task" }).click();
      // It opens from a height of 0, and WebKit has no innerText for what is in a box that high.
      await settle(page);
      const drawn = () =>
        page.locator(".sbk-task-rich-text").evaluate((el) => ({
          text: (el as HTMLElement).innerText,
          tops: [...el.querySelectorAll("li, .sbk-rich-text__section")]
            .filter((part) => part.getClientRects().length > 0)
            .map((part) => part.getBoundingClientRect().top - el.getBoundingClientRect().top),
        }));
      expect((await drawn()).text).toMatch(/^One\s+Two\s+Three\s+Show more$/);
      await page.emulateMedia({ media: "print" });
      const cut = await drawn();
      expect(cut.text).toMatch(/Four\s+One[^]*The end$/);
      await page.emulateMedia({ media: "screen" });
      await page.getByRole("button", { name: "Show more" }).click();
      await page.emulateMedia({ media: "print" });
      expect(cut).toEqual(await drawn());
    });

    it("prints a cut attachment with the space it has once opened", async () => {
      const section = (text: string) => ({ type: "section", text: { type: "mrkdwn", text } });
      const page = await harness.open({
        attachments: [
          { blocks: [...["1", "2", "3", "4", "5"].map(section), { type: "markdown", text: "6" }] },
        ],
      });
      const tops = () =>
        page.locator(".sbk-block").evaluateAll((els) => {
          const [first, ...rest] = els.map((el) => el.getBoundingClientRect().top);
          return rest.map((top) => top - first!);
        });
      await page.emulateMedia({ media: "print" });
      const cut = await tops();
      await page.emulateMedia({ media: "screen" });
      await page.getByRole("button", { name: "Show more" }).click();
      await page.emulateMedia({ media: "print" });
      expect(cut).toEqual(await tops());
    });

    it("prints a cut table with its button in place and without the fade", async () => {
      const page = await harness.open(cutTable);
      await page.emulateMedia({ media: "print" });
      const { opacity, transform } = await page.locator(".sbk-table__open").evaluate((el) => {
        const { opacity, transform } = getComputedStyle(el);
        return { opacity, transform };
      });
      expect({ opacity, transform }).toEqual({ opacity: "1", transform: "none" });
      const fade = await page
        .locator(".sbk-table__cut")
        .evaluate((el) => getComputedStyle(el, "::after").display);
      expect(fade).toBe("none");
    });

    // The gradient that sweeps over it is a background, and its own fill is transparent meanwhile.
    it.each([
      ["plan", "catalog/agents/plan", ".sbk-plan__pill-title--running"],
      ["task", "catalog/agents/task-card-statuses", ".sbk-task-card__pill-title--running"],
    ])("prints the title of a running %s in plain text", async (_what, name, selector) => {
      const page = await harness.open(await fixture(name));
      const fill = () =>
        page
          .locator(selector)
          .first()
          .evaluate((el) => getComputedStyle(el).webkitTextFillColor);
      expect(await fill()).toBe("rgba(0, 0, 0, 0)");
      await page.emulateMedia({ media: "print" });
      const color = await page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).color);
      expect(await fill()).toBe(color);
    });
  });
});
