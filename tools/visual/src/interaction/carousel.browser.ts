// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle } from "./harness";
import { inEachEngine, plain } from "./helpers";

// Opening a page takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

inEachEngine((_engine, harness) => {
  describe("carousel width", () => {
    const card = (title: string) => ({ type: "card", title: plain(title), body: plain("Short") });
    const carousel = (...titles: string[]) => ({ type: "carousel", elements: titles.map(card) });
    const wide = { width: 800, height: 700 };

    /** Where the arrows and the card on show stand, from the start of the room the carousel has. */
    const places = (page: Page) =>
      page.locator(".sbk-carousel").evaluate((el) => {
        const room = el.parentElement!.getBoundingClientRect();
        const rtl = getComputedStyle(el).direction === "rtl";
        const place = (selector: string) => {
          const box = el.querySelector(selector)!.getBoundingClientRect();
          const start = rtl ? room.right - box.right : box.left - room.left;
          return [Math.round(start), Math.round(start + box.width)];
        };
        return {
          room: Math.round(room.width),
          previous: place('[aria-label="Previous slide"]'),
          card: place(".sbk-carousel__item:not([inert]) .sbk-card__box"),
          next: place('[aria-label="Next slide"]'),
        };
      });
    // extra/wide/carousel*: Slack's arrows of 36px, 24px from a card of at most 340px.
    const SLACK = { previous: [0, 36], card: [60, 400], next: [424, 460] };

    const MOUNTS: Record<string, Mount> = {
      "a message": { blocks: [carousel("One", "Two")] },
      "a message, with one card": { blocks: [carousel("One")] },
      ...Object.fromEntries(
        // It stands at the start of its item, however that is aligned.
        ["center", "end"].map((horizontal_alignment) => [
          `a layout item aligned to the ${horizontal_alignment}`,
          {
            blocks: [
              {
                type: "layout",
                label: "Cards",
                rows: [{ items: [{ horizontal_alignment, block: carousel("One", "Two") }] }],
              },
            ],
          },
        ]),
      ),
      "an attachment": { attachments: [{ blocks: [carousel("One", "Two")] }] },
    };
    it.each(Object.keys(MOUNTS))("keeps the next arrow beside the card in %s", async (name) => {
      const { room, ...drawn } = await places(
        await harness.open(MOUNTS[name]!, { viewport: wide }),
      );
      // Otherwise the room holds the arrow there, not the carousel.
      expect(room).toBeGreaterThan(500);
      expect(drawn).toEqual(SLACK);
    });

    it("starts at the right on a right-to-left page", async () => {
      const page = await harness.open(MOUNTS["a message"]!, { viewport: wide });
      await page.evaluate(() => document.documentElement.setAttribute("dir", "rtl"));
      await settle(page);
      const { room, ...drawn } = await places(page);
      expect(room).toBeGreaterThan(500);
      expect(drawn).toEqual(SLACK);
    });

    it("takes the whole width where there is less than 460px", async () => {
      const page = await harness.open(MOUNTS["a message"]!, {
        viewport: { width: 375, height: 700 },
      });
      const { room, ...drawn } = await places(page);
      expect(room).toBeLessThan(460);
      expect(drawn).toEqual({
        previous: [0, 36],
        card: [60, room - 60],
        next: [room - 36, room],
      });
    });

    it("keeps the arrows and the card in place when the keyboard moves to the next card", async () => {
      const page = await harness.open(MOUNTS["a message"]!, { viewport: wide });
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await page.waitForSelector('.sbk-carousel__item[aria-label="2 of 2"]:not([inert])');
      await settle(page);
      expect(await places(page)).toMatchObject(SLACK);
    });
  });
});
