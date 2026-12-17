// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { inputState, OPEN_STATES, STATES, stateFor } from "./states";

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(() => browser.close());

/** A stand-in for our time picker: a label around its input, whose list opens on click. */
const OURS = `<!doctype html><body>
  <label class="sbk-timepicker__control"><input value="1:37 PM"></label>
  <script>
    document.querySelector("label").addEventListener("click", () => {
      document.body.dataset.open = "true";
    });
  </script>
</body>`;

/** A reference with the field Slack captured, its focus ring on its input or not. */
const reference = (ring: boolean) => `<!doctype html><body><div id="sbk-reference">
  <input value="1:37 PM" style="box-shadow:${ring ? "rgb(18, 100, 163) 0px 0px 0px 1px" : "none"}">
  <div data-sbk-layer="popover"><input style="box-shadow:rgb(0, 0, 0) 0px 0px 0px 1px"></div>
</div></body>`;

async function openWith(ring: boolean): Promise<[string | undefined, string | undefined]> {
  const ours: Page = await browser.newPage();
  const ref: Page = await browser.newPage();
  await ours.setContent(OURS);
  await ref.setContent(reference(ring));
  await OPEN_STATES.open.ours(ours, ref);
  const state = await ours.evaluate(
    () => [document.body.dataset.open, document.activeElement?.localName] as [string, string],
  );
  await ours.close();
  await ref.close();
  return state;
}

describe("the open state on a time picker", () => {
  // capture.js opens Slack's field with scripted events, which leave it unfocused, while a click
  // on our label focuses its input and draws a ring the reference doesn't have.
  it("opens the list with the field unfocused when the reference's field is", async () => {
    expect(await openWith(false)).toEqual(["true", "body"]);
  });

  it("keeps the field focused when the reference's field has Slack's focus ring", async () => {
    expect(await openWith(true)).toEqual(["true", "input"]);
  });
});

/** A chart in a 320px message: its 400px card scrolls sideways, its menu button out of view. */
const NARROW_CHART = `<!doctype html><body><div id="sbk-render" style="width:320px">
  <div id="scroller" style="overflow:auto">
    <div style="width:400px;position:relative;height:60px">
      <div class="sbk-hover-actions sbk-hover-actions--chart" style="position:absolute;top:12px;right:12px;opacity:0">
        <span class="sbk-hover-actions__menu-root"><button class="sbk-hover-actions__button">More actions</button></span>
      </div>
    </div>
  </div>
</div></body>`;

describe("keyboard focus on a control a scroller hides", () => {
  it("scrolls it into view, as capture.js does before it asks for the Tab", async () => {
    const page = await browser.newPage();
    await page.setContent(NARROW_CHART);
    await inputState({ input: "focus", target: { kind: "menu", index: 1 } }).ours(page, page);
    const scrolled = await page.evaluate(() => document.getElementById("scroller")!.scrollLeft);
    await page.close();
    // The button's right edge, 12px in from the card's 400px, lands on the scroller's 320px edge.
    expect(scrolled).toBe(68);
  });
});

/** A stand-in for our conversations select: a combobox whose list opens on click. */
const CONVERSATIONS = (names: string[]) => `<!doctype html><body>
  <input role="combobox" aria-label="Select private conversation">
  <div role="listbox" hidden>${names.map((n) => `<div role="option">${n}</div>`).join("")}</div>
  <script>
    document.querySelector("input").addEventListener("click", () => {
      document.querySelector("[role=listbox]").hidden = false;
    });
    for (const o of document.querySelectorAll("[role=option]"))
      o.addEventListener("click", () => (document.body.dataset.picked = o.textContent));
  </script>
</body>`;

describe("the filtered conversations pick", () => {
  // Its list shows only private channels, so a run-wide placeholder can name a channel it doesn't
  // show: both sides pick by position instead (interactions.ts picks option-1).
  it("picks the list's first option, whatever the capture named it", async () => {
    const page = await browser.newPage();
    await page.setContent(CONVERSATIONS(["channel-three", "channel-two", "channel-one"]));
    await stateFor("catalog/actions/filtered-conversations-select@pick+mobile")!.ours(page);
    expect(await page.evaluate(() => document.body.dataset.picked)).toBe("channel-three");
    await page.close();
  });
});

/** Our carousel as it was before December 2026: a row that scrolls, its arrows on the side. */
const SCROLLING_CAROUSEL = `<!doctype html><body><div class="sbk-carousel">
  <div class="sbk-carousel__scroller" style="width:100px;overflow-x:auto"><div style="width:500px;height:10px"></div></div>
</div></body>`;

/** Our carousel since: one card at a time, the next one shown by the Next slide button. */
const ONE_CARD_CAROUSEL = `<!doctype html><body><div class="sbk-carousel">
  <button aria-label="Previous slide" aria-disabled="true" type="button">Previous</button>
  <button aria-label="Next slide" type="button" onclick="document.body.dataset.shown = '2'">Next</button>
</div></body>`;

describe("the carousel's @scrolled state", () => {
  const scrolled = STATES["catalog/card-and-carousel/carousel@scrolled"]!;

  // Slack's carousel scrolled 356px on a press of its right arrow until it began showing one card
  // at a time. References captured then replay as they were; the new ones press Next slide.
  it("scrolls our row 356px while the carousel is a scrolling row", async () => {
    const page = await browser.newPage();
    await page.setContent(SCROLLING_CAROUSEL);
    await scrolled.ours(page);
    expect(
      await page.evaluate(() => document.querySelector(".sbk-carousel__scroller")!.scrollLeft),
    ).toBe(356);
    await page.close();
  });

  it("presses Next slide once the carousel shows one card at a time", async () => {
    const page = await browser.newPage();
    await page.setContent(ONE_CARD_CAROUSEL);
    await scrolled.ours(page);
    expect(await page.evaluate(() => document.body.dataset.shown)).toBe("2");
    await page.close();
  });
});
