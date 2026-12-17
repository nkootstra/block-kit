// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Since December 2026 Block Kit Builder hashes its CSS module class names (`toggleBarButton__IiA5U`
// became `IiA5UE`). The Slack selectors find each control by its attributes and structure, in
// the markup the Builder draws today and in the references captured before.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { type Kind, SLACK } from "./targets";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});
afterAll(() => browser.close());

/** Today's Builder markup, as read in it on 13 December 2026 (classes as it hashes them). */
const TODAY = `<div class="p-bkb_preview__message">
  <div data-qa="bkb_block_name"><div class="p-block_kit_renderer__block_wrapper"><div class="G68co6">
    <div role="group" aria-label="Plan">
      <button class="c-button-unstyled IiA5UE F4R7fG" data-qa="unstyled-button" id="pill" aria-expanded="true" type="button">Plan</button>
      <div role="list" data-qa="plan-block-content">
        <div role="listitem"><div data-qa="task-item"><div class="IHrcSw"><div class="xy40Em"></div><button class="c-button-unstyled JCwFcY StNahn" data-qa="unstyled-button" id="task" aria-expanded="true" type="button">Fetch data</button></div></div></div>
      </div>
    </div>
  </div></div></div>
  <div data-qa="bkb_block_name"><div class="p-block_kit_renderer__block_wrapper">
    <div class="qaUNYy" data-qa="bk_container_block" role="group" aria-label="Collapsible Container (Expanded)">
      <button class="c-button-unstyled DmCZ12" data-qa="bk_container_block_header" id="collapse" aria-expanded="true" type="button">Details</button>
    </div>
  </div></div>
  <div class="Sefd2f" data-qa="bk_card_block" id="card"></div>
  <div role="group" aria-roledescription="carousel">
    <button class="c-button-unstyled c-icon_button" aria-label="Previous slide" aria-disabled="true" id="arrow-1" type="button"></button>
    <button class="c-button-unstyled c-icon_button" aria-label="Next slide" id="arrow-2" type="button"></button>
  </div>
  <div class="qPZHHj" data-qa="data-table-block-x" role="group"><div class="JT5Zfy"><div id="data-table-x" role="table">
    <div data-qa="data-table-expandable-cell" class="Vxy9WO" id="cell">
      <button class="c-button-unstyled c-icon_button" aria-label="Expand cell" id="cellexpand" type="button"></button>
    </div>
  </div></div></div>
  <div class="c-message_actions__group PYrywg" role="group"><button class="c-message_actions__button" aria-label="More actions" id="menu"></button></div>
  <div class="c-message_actions__group f1RWjL" role="group"><button class="c-message_actions__button" aria-label="Download table" id="action"></button></div>
</div>`;

/** The same controls as the references captured before December 2026 recorded them. */
const BEFORE = `<div class="p-bkb_preview__message">
  <div data-qa="bkb_block_name"><div class="p-block_kit_renderer__block_wrapper"><div class="block__G68co"><div>
    <button class="c-button-unstyled toggleBarButton__IiA5U" id="pill" aria-expanded="false" type="button">Plan</button>
    <button class="c-button-unstyled taskHeaderSlim__JCwFc taskHeaderCollapsible__StNah" id="task" aria-expanded="true" type="button">Fetch data</button>
  </div></div></div></div>
  <div data-qa="bkb_block_name"><div class="p-block_kit_renderer__block_wrapper">
    <div class="container__qaUNY" data-qa="bk_container_block" role="group" aria-label="Collapsible Container (Expanded)">
      <button class="c-button-unstyled header__DmCZ1" data-qa="bk_container_block_header" id="collapse" aria-expanded="true" type="button">Details</button>
    </div>
  </div></div>
  <div class="card__Sefd2" data-qa="bk_card_block" id="card"></div>
  <div class="p-gallery_scroller">
    <span class="p-gallery_scroller__arrow p-gallery_scroller__arrow--left"><button class="c-button-unstyled c-icon_button" aria-label="Scroll left" id="arrow-1" type="button"></button></span>
    <span class="p-gallery_scroller__arrow p-gallery_scroller__arrow--right"><button class="c-button-unstyled c-icon_button" aria-label="Scroll right" id="arrow-2" type="button"></button></span>
  </div>
  <div data-qa="data-table-expandable-cell" class="dataTableBlockCellWrapper__Vxy9W" id="cell">
    <div class="dataTableBlockCellExpandButton__CzpTL"><button class="c-button-unstyled" aria-label="Expand cell" id="cellexpand" type="button"></button></div>
  </div>
  <div class="c-message_actions__group chartActionsGroup__PYryw" role="group"><button class="c-message_actions__button" aria-label="More actions" id="menu"></button></div>
  <div class="c-message_actions__group" role="group"><button class="c-message_actions__button" aria-label="Download table" id="action"></button></div>
</div>`;

// A collapsible container's header is a group's expanding button too: only `collapse` may find it.
const KINDS: Kind[] = [
  "pill",
  "task",
  "collapse",
  "card",
  "cell",
  "cellexpand",
  "menu",
  "action",
  "arrow",
];

describe("Slack selectors", () => {
  for (const [when, html] of [
    ["today's Builder", TODAY],
    ["references captured before", BEFORE],
  ] as const)
    it(`find each control in ${when}`, async () => {
      await page.setContent(html);
      const found = await page.evaluate(
        ([kinds, selectors]) =>
          Object.fromEntries(
            kinds.map((k) => [k, [...document.querySelectorAll(selectors[k]!)].map((e) => e.id)]),
          ),
        [KINDS, SLACK] as const,
      );
      // A carousel's two buttons are found previous before next, as arrow-1 and arrow-2.
      expect(found).toEqual({
        ...Object.fromEntries(KINDS.map((k) => [k, [k]])),
        arrow: ["arrow-1", "arrow-2"],
      });
    });
});
