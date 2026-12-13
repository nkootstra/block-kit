import { describe, expect, it } from "bun:test";
import { normalize } from "./normalize";

describe("normalize", () => {
  it("redacts the Builder workspace's members and IDs (redact.ts)", () => {
    expect(
      normalize('<strong data-qa="member_name">Ada Lovelace</strong><span>T0EXAMPLE01</span>'),
    ).toBe('<strong data-qa="member_name">User One</strong><span>T0000001</span>');
  });

  it('empties a field whose frozen value is the string "undefined"', () => {
    // catalog/actions/selects-with-initial-options@open+dark: an older snapshot froze an input
    // with no value as value="undefined", which then renders as text in the reference.
    expect(
      normalize(
        '<input type="text" value="undefined" style="box-sizing:border-box"><p>undefined</p>',
      ),
    ).toBe('<input type="text" value="" style="box-sizing:border-box"><p>undefined</p>');
  });

  it("gives back a size the snapshot cut to six digits", () => {
    // catalog/agents/plan@expanded: Slack laid the first task out 121.3125px tall, and the
    // snapshot stored "121.312px", which the reference floored to 121.296875 and drew a later
    // line a pixel higher than Slack did.
    expect(normalize('<div style="height:121.312px;width:344px;flex-basis:1234.55px"></div>')).toBe(
      '<div style="height:121.3125px;width:344px;flex-basis:1234.546875px"></div>',
    );
  });

  it("leaves sizes that aren't a cut 1/64 of a pixel, and other properties, alone", () => {
    const html =
      '<div style="height:33.3333px;width:10.5px;line-height:19.0668px;margin-top:121.312px"></div>';
    expect(normalize(html)).toBe(html);
  });

  it("applies a maintainer's local mapping for names Slack doesn't mark up", () => {
    expect(normalize("<p>Acme</p>", { Acme: "Example" })).toBe("<p>Example</p>");
  });

  describe("the Builder's block chrome, now that it hashes its class names", () => {
    const shadow =
      "box-shadow:rgba(29, 28, 29, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.08) 0px 4px 12px 0px;";
    const meta = (motion: Record<string, unknown>) =>
      `<script type="application/json" id="sbk-reference-meta">${JSON.stringify({ width: 400, motion, targets: { "button-1": "4" } })}</script>`;
    const block = (wrapperStyle: string) =>
      `<div role="group" aria-label="Actions block, position 1 of 1" class="_5blEX E_D_Sg" draggable="true" style="${wrapperStyle}" data-ref="3">` +
      '<div class="I4wgfj"><div class="p-bkb_preview__block"><button class="c-button" data-ref="4">Go</button></div></div>' +
      '<div class="z8zkgf" data-ref="5"><button class="c-button-unstyled jNC8rS" data-qa="unstyled-button" aria-label="Actions block options" type="button" data-ref="6">' +
      '<svg data-qa="reorder" aria-hidden="true"><path d="M0 0"></path></svg></button></div></div>';
    const motion = {
      "3": { "transition-property": "box-shadow", cursor: "grab" },
      "4": { cursor: "pointer" },
      "5": { "transition-property": "opacity" },
      "6": { cursor: "pointer" },
    };

    it("drops the hover shadow, the drag handle's sidebar and their motion", () => {
      expect(normalize(meta(motion) + block(`border-top-color:red;${shadow}margin-top:-4px`))).toBe(
        meta({ "4": { cursor: "pointer" } }) +
          '<div role="group" aria-label="Actions block, position 1 of 1" class="_5blEX E_D_Sg" draggable="true" style="border-top-color:red;margin-top:-4px" data-ref="3">' +
          '<div class="I4wgfj"><div class="p-bkb_preview__block"><button class="c-button" data-ref="4">Go</button></div></div></div>',
      );
    });

    it("leaves a reference without the chrome as it is", () => {
      const html = `${meta({ "4": { cursor: "pointer" } })}<div class="p-bkb_preview__block"><button class="c-button" data-ref="4">Go</button></div>`;
      expect(normalize(html)).toBe(html);
    });
  });

  it("drops the Builder's selection highlight from a block captured while selected", () => {
    const html =
      '<div role="group" class="dragWrapper___5blE isDraggable__E_D_S" draggable="true" style="border-top-color:red;' +
      "box-shadow:rgba(29, 28, 29, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.08) 0px 4px 12px 0px;" +
      'margin-top:-4px"><div class="p-bkb_preview__block p-bkb_preview__block--active"></div></div>';
    expect(normalize(html)).toBe(
      '<div role="group" class="dragWrapper___5blE isDraggable__E_D_S" draggable="true" style="border-top-color:red;' +
        'margin-top:-4px"><div class="p-bkb_preview__block p-bkb_preview__block--active"></div></div>',
    );
  });

  it("lets the pinned 12:00 PM lay out at its own width instead of the captured time's", () => {
    // From catalog/section/button, captured when the preview showed 7:37 PM: the snapshot pinned
    // the timestamp to that time's 50.3125px flex basis, and the wider "12:00 PM" wrapped.
    const html =
      '<span role="none" class="c-timestamp c-timestamp--static" data-ts="1495733843.826540" style="box-sizing:border-box;color:rgb(97, 96, 97);display:block;flex-basis:50.3125px;flex-shrink:0;font-size:12px;line-height:17.6002px;margin-right:5px;min-height:auto" data-ref="1"><span class="c-timestamp__label" data-qa="timestamp_label" style="box-sizing:border-box;color:rgb(97, 96, 97);line-height:17.6002px;margin-right:5px">12:00 PM</span></span>';
    expect(normalize(html)).toBe(
      '<span role="none" class="c-timestamp c-timestamp--static" data-ts="1495733843.826540" style="box-sizing:border-box;color:rgb(97, 96, 97);display:block;font-size:12px;line-height:17.6002px;margin-right:5px;min-height:auto" data-ref="1"><span class="c-timestamp__label" data-qa="timestamp_label" style="box-sizing:border-box;color:rgb(97, 96, 97);line-height:17.6002px;margin-right:5px">12:00 PM</span></span>',
    );
  });

  it("gives an unresolved mention's placeholder one width, whatever Slack drew that time", () => {
    // Slack draws a loading bar of a random width (80, 120 or 160px) for a mention it can't
    // resolve; at 160px it no longer fit message/mrkdwn's line and moved everything below it.
    const bar = (width: string) =>
      `<span class="c-missing_text c-missing_text--non-existent" style="background-color:rgba(29, 28, 29, 0.06);border-top-width:1px;display:inline-block;height:8px;width:${width}"></span>`;
    const pinned = (live: string) =>
      bar("120px").replace("></span>", ` data-sbk-live-width="${live}"></span>`);
    expect(normalize(bar("160px"))).toBe(pinned("160"));
    expect(normalize(bar("80px"))).toBe(pinned("80"));
    expect(normalize(bar("120px"))).toBe(bar("120px"));
  });

  it("keeps the width Slack drew a resized placeholder at, so a popover over it can follow it", () => {
    // extra/fidelity/rich-text-rich-text-list/many-items@hover-mention-2: Slack centred the user
    // group's tooltip over a 160px bar; at 120px the bar sits elsewhere, and compare.ts moves the
    // tooltip with it. Normalizing again keeps the width it recorded.
    const live = `<span class="c-missing_text c-missing_text--non-existent" style="display:inline-block;height:8px;transform-origin:80px 4px;width:160px"></span>`;
    const once = normalize(live);
    expect(once).toBe(
      `<span class="c-missing_text c-missing_text--non-existent" style="display:inline-block;height:8px;transform-origin:60px 4px;width:120px" data-sbk-live-width="160"></span>`,
    );
    expect(normalize(once)).toBe(once);
  });

  it("lets the lines around a resized placeholder lay out again, without the heights they froze", () => {
    // extra/fidelity/rich-text-rich-text-list/many-items@mobile: the user group's bar was 160px
    // live (its transform origin is still 80px), which wrapped the paragraph onto a sixth line, and
    // every box around it froze that height. At 120px the bar fits the first line; with the frozen
    // heights kept, the reference left a blank line below the paragraph.
    const html = (bar: string, height: string) =>
      `<div class="p-rich_text_block" style="display:block;height:${height}px;width:320px"><div class="p-rich_text_section" style="height:${height}px;min-height:auto;width:320px">Hey ${bar}</div></div><div class="p-rich_text_section" style="height:22px;width:320px">Next</div>`;
    const bar = (width: number, origin: number) =>
      `<span class="c-missing_text c-missing_text--non-existent" style="display:inline-block;height:8px;perspective-origin:${origin}px 4px;transform-origin:${origin}px 4px;width:${width}px"></span>`;
    const released = (live: number) =>
      `<div class="p-rich_text_block" style="display:block;width:320px"><div class="p-rich_text_section" style="min-height:auto;width:320px">Hey ${bar(120, 60).replace("></span>", ` data-sbk-live-width="${live}"></span>`)}</div></div><div class="p-rich_text_section" style="height:22px;width:320px">Next</div>`;
    expect(normalize(html(bar(120, 80), "132"))).toBe(released(160));
    expect(normalize(html(bar(80, 40), "110"))).toBe(released(80));
    // Normalizing again changes nothing, and a bar that was already 120px keeps its boxes' heights.
    expect(normalize(released(160))).toBe(released(160));
    expect(normalize(html(bar(120, 60), "110"))).toBe(html(bar(120, 60), "110"));
  });

  it("keeps box shadows that belong to the blocks themselves", () => {
    const html =
      '<div class="c-link" style="box-shadow:rgba(0, 0, 0, 0.1) 0px 0px 0px 1px inset"></div>';
    expect(normalize(html)).toBe(html);
  });

  describe("restores the glyphs the capture replaced with '?'", () => {
    const page = (body: string, rules: string) =>
      `<style>\n${rules}\n</style></head>\n<body>${body}</body>`;

    it("draws an icon's glyph from Slack's icon font", () => {
      const html = page(
        '<i class="c-icon c-icon--caret-down" type="caret_down" data-ref="1"></i>',
        '[data-ref="1"]::before{content:"?";color:red;content:"?";font-family:"Slack v2"}',
      );
      expect(normalize(html)).toContain(
        '[data-ref="1"]::before{content:"\\e271";color:red;content:"\\e271";font-family:"Slack v2";',
      );
    });

    it("draws each list level's bullet", () => {
      const html = page(
        '<ul class="p-rich_text_list__bullet" data-indent="0"><li data-ref="1">a</li></ul>' +
          '<ul class="p-rich_text_list__bullet" data-indent="1"><li data-ref="2">b' +
          '<ul class="p-rich_text_list__bullet" data-indent="2"><li data-ref="3">c</li></ul></li>' +
          '<li data-ref="4">d</li></ul>',
        [1, 2, 3, 4].map((n) => `[data-ref="${n}"]::before{content:"?"}`).join("\n"),
      );
      const out = normalize(html);
      expect(out).toContain('[data-ref="1"]::before{content:"\\e506"}');
      expect(out).toContain('[data-ref="2"]::before{content:"\\e507"}');
      expect(out).toContain('[data-ref="3"]::before{content:"\\e509"}');
      expect(out).toContain('[data-ref="4"]::before{content:"\\e507"}');
    });

    it("keeps an emoji's trailing zero-width space invisible", () => {
      const html = page(
        '<span class="c-emoji c-emoji--inline" data-ref="1"></span>',
        '[data-ref="1"]::after{content:"?" / "";width:0px;content:"?" / ""}',
      );
      expect(normalize(html)).toContain(
        '[data-ref="1"]::after{content:"\\200b" / "";width:0px;content:"\\200b" / ""}',
      );
    });
  });

  it("gives a modal body Slack's narrow, idle-invisible scrollbar, which a snapshot can't capture", () => {
    const html =
      "<style>\n</style></head>\n" +
      '<body><div class="p-bkb_preview_modal__body p-bkb_preview_modal__body--slack_scrollbar"></div></body>';
    expect(normalize(html)).toContain(
      ".p-bkb_preview_modal__body--slack_scrollbar::-webkit-scrollbar{width:8px}",
    );
  });

  it("adds the modal scrollbar rules only once", () => {
    const html =
      "<style>\n</style></head>\n" +
      '<body><div class="p-bkb_preview_modal__body--slack_scrollbar"></div></body>';
    const twice = normalize(normalize(html));
    expect(twice.split("--slack_scrollbar::-webkit-scrollbar{").length).toBe(2);
  });

  it("keeps an icon's glyph upright although its <i> host is italic", () => {
    const html =
      '<style>\n[data-ref="1"]::before{content:"\\e023";font-family:"Slack v2"}\n</style></head>\n' +
      '<body><i class="c-icon c-icon--calendar" data-ref="1"></i></body>';
    expect(normalize(html)).toContain(
      '[data-ref="1"]::before{content:"\\e023";font-family:"Slack v2";font-style:normal}',
    );
  });

  it("leaves a pseudo-element's captured font style alone", () => {
    const html =
      '<style>\n[data-ref="1"]::before{content:"x";font-style:oblique}\n</style></head>\n' +
      '<body><i data-ref="1"></i></body>';
    expect(normalize(html)).toBe(html);
  });

  it("lets carousel cards wrap again inside the nowrap gallery scroller", () => {
    const html =
      "<style>\n</style></head>\n" +
      '<body><div class="p-gallery_scroller__content" style="text-wrap-mode:nowrap"></div></body>';
    expect(normalize(html)).toContain(".p-gallery_scroller__content>*{text-wrap-mode:wrap}");
  });

  it("adds the carousel wrap rule only once", () => {
    const html =
      "<style>\n</style></head>\n" + '<body><div class="p-gallery_scroller__content"></div></body>';
    expect(normalize(normalize(html)).split(".p-gallery_scroller__content>*{").length).toBe(2);
  });

  it("gives a data table's scroller Slack's 8px, idle-invisible scrollbar", () => {
    const html =
      "<style>\n</style></head>\n" +
      '<body><div class="dataTableBlockContainer__JT5Zf" style="overflow-x:auto"></div></body>';
    const out = normalize(normalize(html));
    expect(
      out.split(".dataTableBlockContainer__JT5Zf::-webkit-scrollbar{width:8px;height:8px}"),
    ).toHaveLength(2);
  });

  it("finds the data table's scroller by what it holds once Slack hashes its class names", () => {
    // Block Kit Builder, 13 December 2026: `dataTableBlockContainer__JT5Zf` became `JT5Zfy`.
    const html =
      "<style>\n</style></head>\n" +
      '<body><div class="JT5Zfy" data-ref="6"><div id="data-table-jYeJN" role="table" class="qLFLv3"></div></div></body>';
    const out = normalize(normalize(html));
    expect(out.split(".JT5Zfy::-webkit-scrollbar{width:8px;height:8px}")).toHaveLength(2);
  });

  it("keeps a link Slack doesn't underline free of the browser's default underline", () => {
    const html =
      '<a class="c-link" href="https://a.test" style="color:blue">a</a>' +
      '<a class="c-link c-link--underline" href="https://a.test" style="text-decoration:underline">b</a>';
    expect(normalize(html)).toBe(
      '<a class="c-link" href="https://a.test" style="text-decoration:none;color:blue">a</a>' +
        '<a class="c-link c-link--underline" href="https://a.test" style="text-decoration:underline">b</a>',
    );
  });
});
