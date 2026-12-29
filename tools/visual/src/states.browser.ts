// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { runSteps } from "./probes";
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
const reference = (
  ring: boolean,
  before = "",
) => `<!doctype html><body><div id="sbk-reference">${before}
  <input value="1:37 PM" style="box-shadow:${ring ? "rgb(18, 100, 163) 0px 0px 0px 1px" : "none"}">
  <div data-sbk-layer="popover"><input style="box-shadow:rgb(0, 0, 0) 0px 0px 0px 1px"></div>
</div></body>`;

async function openWith(
  ring: boolean,
  before?: string,
): Promise<[string | undefined, string | undefined]> {
  const ours: Page = await browser.newPage();
  const ref: Page = await browser.newPage();
  await ours.setContent(OURS);
  await ref.setContent(reference(ring, before));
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

  // extra/modal/optional-groups@open: its date field comes after checkboxes and radio buttons.
  it.each(["checkbox", "radio"])("reads the ring from the field, not from a %s", async (type) => {
    expect(await openWith(true, `<input type="${type}">`)).toEqual(["true", "input"]);
  });
});

/** A chart in a 320px message: its 400px card scrolls sideways, its menu button out of view. */
const NARROW_CHART = (
  overflow: "auto" | "hidden",
) => `<!doctype html><body><div id="sbk-render" style="width:320px">
  <div id="scroller" style="overflow:${overflow}">
    <div style="width:400px;position:relative;height:60px">
      <div class="sbk-hover-actions sbk-hover-actions--chart" style="position:absolute;top:12px;right:12px;opacity:0">
        <span class="sbk-hover-actions__menu-root"><button class="sbk-hover-actions__button" aria-label="More actions" style="box-sizing:border-box;width:28px;height:28px;padding:0"></button></span>
      </div>
    </div>
  </div>
</div></body>`;

/** A button in view and one out of view in a 300px container, after a button to click first. */
const TWO_BUTTONS = `<!doctype html><body>
  <button id="first">First</button>
  <div id="sbk-render">
    <div id="scroller" style="position:relative;width:300px;height:60px;overflow:hidden">
      <div style="width:600px;height:40px"></div>
      <button class="sbk-button" style="position:absolute;top:0;left:240px;width:40px">In</button>
      <button class="sbk-button" style="position:absolute;top:0;left:540px;width:40px">Out</button>
    </div>
  </div>
  <script>
    document.addEventListener("keydown", (e) => (document.body.dataset.pressed = e.key));
  </script>
</body>`;

describe("keyboard focus on a control in a container that scrolls", () => {
  for (const overflow of ["auto", "hidden"] as const)
    it(`scrolls to it as the browser does, with overflow: ${overflow}`, async () => {
      const page = await browser.newPage();
      await page.setContent(NARROW_CHART(overflow));
      await inputState({ input: "focus", target: { kind: "menu", index: 1 } }).ours(page, page);
      const scrolled = await page.evaluate(() => document.getElementById("scroller")!.scrollLeft);
      await page.close();
      // The end of the 400px card in its 320px container, not just far enough to show the button.
      expect(scrolled).toBe(80);
    });

  it("goes back to the start when the Tab scrolled on to the next control", async () => {
    const page = await browser.newPage();
    await page.setContent(TWO_BUTTONS);
    // Focus by script after a click isn't keyboard focus, so this one needs the Tab.
    await page.click("#first");
    await inputState({ input: "focus", target: { kind: "button", index: 1 } }).ours(page, page);
    const state = await page.evaluate(() => [
      document.body.dataset.pressed,
      document.activeElement!.textContent,
      document.getElementById("scroller")!.scrollLeft,
    ]);
    await page.close();
    expect(state).toEqual(["Tab", "In", 0]);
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

describe("a click on a control in a container that scrolls", () => {
  // catalog/data-visualization/area-multi-series@menu+mobile
  it("scrolls no further than the control's edge, as capture.js does", async () => {
    const page = await browser.newPage();
    await page.setContent(NARROW_CHART("auto"));
    await runSteps(page, [{ click: "menu-1" }]);
    expect(await page.evaluate(() => document.querySelector("#scroller")!.scrollLeft)).toBe(68);
    await page.close();
  });
});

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

/**
 * A stand-in for our users select, on its own or in a selection dialog. Its list opens on click with
 * `names`, and typing leaves the names that hold what was typed.
 */
const USERS = (names: string[], label: string, inDialog: boolean) => `<!doctype html><body>
  ${inDialog ? `<button type="button">${label}</button>` : ""}
  <div ${inDialog ? 'role="dialog"' : ""}><input role="combobox" aria-label="${label}"></div>
  <div role="listbox" hidden>${names.map((n) => `<div role="option">${n}</div>`).join("")}</div>
  <script>
    const field = document.querySelector("input");
    const options = [...document.querySelectorAll("[role=option]")];
    field.addEventListener("click", () => {
      document.querySelector("[role=listbox]").hidden = false;
    });
    field.addEventListener("input", () => {
      for (const o of options) o.hidden = !o.textContent.includes(field.value);
    });
    for (const o of options)
      o.addEventListener("click", () => (document.body.dataset.picked = o.textContent));
  </script>
</body>`;

// Ours lists the members the reference shows, so the one the probe found by "slackbot" is there under
// whatever number the redaction gave it: One in a capture of its own, Five in a full run.
describe("a search for the member a reference shows", () => {
  it.each([
    ["contexts/users_select/actions@typed-user", "Select a user", false],
    ["extra/fidelity/multi-users-select/initial-value@typed-user", "Label", false],
    ["contexts/multi_users_select/accessory@dialog-found-user", "Select users", true],
    ["catalog/section/multi-conversations-select@dialog-found-user", "Select conversations", true],
  ])("finds them under any number: %s", async (name, label, inDialog) => {
    const page = await browser.newPage();
    page.setDefaultTimeout(2000);
    await page.setContent(USERS(["User Five", "channel-one"], label, inDialog));
    await stateFor(name)!.ours(page);
    expect(await page.getByRole("option").allInnerTexts()).toEqual(["User Five"]);
    expect(await page.getByRole("combobox").inputValue()).toBe("slackbot");
    await page.close();
  });

  it("picks them in the dialog under any number", async () => {
    const page = await browser.newPage();
    page.setDefaultTimeout(2000);
    await page.setContent(USERS(["User Five"], "Select users", true));
    await stateFor("contexts/multi_users_select/accessory@dialog-picked-user")!.ours(page);
    expect(await page.evaluate(() => document.body.dataset.picked)).toBe("User Five");
    await page.close();
  });
});

/** Our carousel: one card at a time, the next one shown by the Next slide button. */
const ONE_CARD_CAROUSEL = `<!doctype html><body><div class="sbk-carousel">
  <button aria-label="Previous slide" aria-disabled="true" type="button">Previous</button>
  <button aria-label="Next slide" type="button" onclick="document.body.dataset.shown = '2'">Next</button>
</div></body>`;

describe("the carousel's @scrolled state", () => {
  const scrolled = STATES["catalog/card-and-carousel/carousel@scrolled"]!;

  it("presses Next slide once the carousel shows one card at a time", async () => {
    const page = await browser.newPage();
    await page.setContent(ONE_CARD_CAROUSEL);
    await scrolled.ours(page);
    expect(await page.evaluate(() => document.body.dataset.shown)).toBe("2");
    await page.close();
  });
});
