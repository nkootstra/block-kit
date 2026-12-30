/* oxlint-disable no-unused-expressions -- this file is a bare function expression, evaluated in the page */
// Freezes the Block Kit Builder preview into a self-contained HTML document.
// Evaluates to an async function taking the Builder's window (a same-origin iframe works too,
// which avoids its CSP blocking eval) and resolving to the HTML string.
// Every element gets the computed styles that differ from its tag's defaults inlined, so the
// snapshot renders the same without Slack's stylesheets.
//
// capture.js passes `options`:
// - `targets`: `[{ address, el }]`, the preview's controls by address (targets.ts). Each gets a
//   `data-ref`, listed in the meta's `targets`.
// - `stateStyles`: also record what each target's `:hover`, `:active`, `:focus` and
//   `:focus-visible` rules change (stateFacts below), in the meta's `stateStyles`.
// - `input`: the real input held during the snapshot (`{ input: "hover", target: "button-1" }`),
//   recorded as the meta's `input`.
// - `full`: for a `+full` capture, what capture.js widened (`{ widenedBy, expanded }`), recorded as
//   the meta's `full`.
async (win = window, options = {}) => {
  const doc = win.document;
  const FIXED_TIME = "12:00 PM";
  // The Builder previews each surface in its own container.
  const ROOTS = {
    message: ".p-bkb_preview__message",
    modal: ".p-bkb_preview_modal",
    home: ".p-bkb_app_home",
  };
  const [surface, root] =
    Object.entries(ROOTS)
      .map(([name, selector]) => [name, doc.querySelector(selector)])
      .find(([, el]) => el) ?? [];
  if (!root) throw new Error("preview not found");

  const frame = doc.createElement("iframe");
  frame.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden";
  doc.body.appendChild(frame);
  const fdoc = frame.contentDocument;
  // What every replay of a reference adds to the browser's own rules: loadReference.ts reads it from
  // this line, so a capture is checked against the page it will replay in. A <b> is `bolder`, 900 in
  // a 700 title. Slack's is always 700, and a snapshot has only ever left a weight out at 700, so a
  // reference without one means 700. A weight that is written down is inline, and wins.
  const REPLAY_RULES = "b,strong{font-weight:700}";
  // A fresh iframe is in quirks mode, where inputs default to border-box; the snapshot renders in
  // standards mode, so read defaults there or Slack's border-box inputs lose it.
  fdoc.open();
  fdoc.write(`<!doctype html><style>${REPLAY_RULES}</style><body></body>`);
  fdoc.close();
  // A tag's defaults, as its replay will resolve them. Many are em-based (an <hr>'s 0.5em margin,
  // an <h2>'s 1.5em font size): measured at the iframe's 16px they'd match Slack's 8px margin and
  // leave it out, and the replay would resolve 0.5em at Slack's 15px. So each probe sits in a
  // parent at the element's parent's font size and takes the element's own font size, except for
  // `font-size` itself, which defaults relative to the parent.
  // An <input>'s defaults depend on its type: a checkbox or radio gets a 3px 3px 3px 4px margin
  // where a text field has none. Probed as a plain <input>, Slack's zero margin on a checkbox
  // matched the text field's default and was left out, and the replay put the box 3px lower.
  // Some defaults follow the text's direction: a list is indented by 40px on the left, or on the
  // right when it's right to left. Probed left to right, the zero Slack gives the right of a Hebrew
  // list matched the default and was left out, and the replay moved the list 40px. So a probe takes
  // the element's direction too, except for `direction` itself, whose default is always `ltr`.
  const defaults = new Map();
  const defaultsFor = (el, fontSize, parentFontSize, direction) => {
    const type = el.localName === "input" ? (el.getAttribute?.("type") ?? "") : "";
    const key = `${el.namespaceURI}|${el.localName}|${type}|${fontSize}|${parentFontSize}|${direction}`;
    if (!defaults.has(key)) {
      const probeIn = (ownFontSize) => {
        const wrapper = fdoc.createElement("div");
        if (parentFontSize) wrapper.style.fontSize = parentFontSize;
        fdoc.body.appendChild(wrapper);
        const probe = fdoc.createElementNS(el.namespaceURI, el.localName);
        if (type) probe.setAttribute("type", type);
        if (ownFontSize && probe.style) probe.style.fontSize = ownFontSize;
        if (probe.style) probe.style.direction = direction;
        (el.namespaceURI === "http://www.w3.org/2000/svg" && el.localName !== "svg"
          ? wrapper.appendChild(fdoc.createElementNS(el.namespaceURI, "svg"))
          : wrapper
        ).appendChild(probe);
        return frame.contentWindow.getComputedStyle(probe);
      };
      const cs = probeIn(fontSize);
      const map = {};
      for (let i = 0; i < cs.length; i++) map[cs[i]] = cs.getPropertyValue(cs[i]);
      map["font-size"] = probeIn(undefined).getPropertyValue("font-size");
      map.direction = "ltr";
      defaults.set(key, map);
    }
    return defaults.get(key);
  };

  // Custom properties (Slack defines hundreds on :root) and logical aliases of physical
  // properties only add noise; the physical values are already inlined.
  const SKIP =
    /^(--|transition|animation|will-change|cursor|caret|-webkit-tap|pointer-events|user-select|-webkit-user|block-size|inline-size|min-block|min-inline|max-block|max-inline|border-block|border-inline|margin-block|margin-inline|padding-block|padding-inline|inset-block|inset-inline|border-start|border-end|column-rule-color|outline-color|text-emphasis-color|-webkit-text-fill-color|-webkit-text-stroke-color)/;
  // Properties an element inherits. One reset to its default (a card's `wrap` inside a `nowrap`
  // scroller) equals the tag default, but still has to be inlined or the parent's value wins.
  const INHERITED =
    /^(color|font|line-height|letter-spacing|word-spacing|text-align|text-indent|text-transform|text-shadow|text-wrap|white-space|word-break|overflow-wrap|hyphens|tab-size|direction|visibility|list-style|quotes|-webkit-text-security)/;
  // Every box keeps its used size: leaving the sizes the content decides to the replay changes
  // what the boxes around them shrink and grow to (a checkbox label's text lost 4px to the box
  // beside it and wrapped). Three corrections make the frozen sizes replay exactly:
  // - A width serializes to six significant digits, so 100.0625 comes out as "100.062px": a hair
  //   short, and a label sized to its text wraps. Layout works in 1/64px units, so a width is
  //   rounded up to the next unit (less the serialization error), which recovers the exact value.
  // - Frozen sizes are final, so a flex item in a row is pinned to its width (flex: 0 0 <width>):
  //   with widths rounded up, a full row could overflow by a fraction of a pixel and squeeze a
  //   tight label after all, and an item with its own flex-basis would ignore its width.
  // - A grid's resolved track list includes its implicit rows; frozen as explicit rows, an item
  //   placed after the grid lands a row lower. CSS Typed OM gives the authored list ("auto auto").
  // - A wrapping flex row sized to its items gets one more layout unit per item. Chrome sizes the
  //   row from the items' unsnapped widths and decides line breaks the same way, so live the row
  //   can be a unit narrower than its snapped items and still hold them on one line; frozen, the
  //   last item (Slack's third action button) dropped to a second line.
  // - Heights are frozen too, except where a set height would stop margins collapsing: a block in
  //   normal flow, at `auto`, whose first or last child's margin collapses through it. Frozen, the
  //   margin stayed inside and the block after it moved up by that much. Leaving every `auto`
  //   height out is wrong elsewhere: Slack's checkbox wrapper, a flex item, was 14px live around
  //   a 14px box with 3px margins, and replayed 20px tall.
  const UNIT = 64;
  const roundUpToUnit = (px) => Math.ceil(px * UNIT - 0.032) / UNIT;
  const inFlowChildren = (el) =>
    [...el.children].filter((child) => {
      const s = win.getComputedStyle(child);
      return s.display !== "none" && s.position !== "absolute" && s.position !== "fixed";
    });
  const BLOCK_FLOW = /^(block|flow-root|list-item)$/;
  const BLOCK_LEVEL = /^(block|flow-root|list-item|flex|grid|table)$/;
  // The child at an edge (0 or -1). A block in an inline element, as in Slack's spans around a
  // section's text, collapses its margins as if that element weren't there.
  const edgeChild = (el, edge) => {
    const child = inFlowChildren(el).at(edge);
    let inner = child;
    while (inner && win.getComputedStyle(inner).display === "inline")
      inner = inFlowChildren(inner).at(edge);
    return inner && BLOCK_LEVEL.test(win.getComputedStyle(inner).display) ? inner : child;
  };
  const collapsesMargins = (el, cs, parentStyle) => {
    if (cs.display !== "block" || !parentStyle) return false;
    let container = el.parentElement;
    while (container && win.getComputedStyle(container).display === "inline")
      container = container.parentElement;
    if (!container || !BLOCK_FLOW.test(win.getComputedStyle(container).display)) return false;
    if (cs.overflow !== "visible" || cs.position === "absolute" || cs.position === "fixed") {
      return false;
    }
    const first = edgeChild(el, 0);
    const last = edgeChild(el, -1);
    const px = (value) => Number.parseFloat(value) || 0;
    const top =
      first &&
      px(cs.paddingTop) === 0 &&
      px(cs.borderTopWidth) === 0 &&
      px(win.getComputedStyle(first).marginTop) !== 0;
    const bottom =
      last &&
      px(cs.paddingBottom) === 0 &&
      px(cs.borderBottomWidth) === 0 &&
      px(win.getComputedStyle(last).marginBottom) !== 0;
    return Boolean(top || bottom);
  };
  // The message time is replaced with FIXED_TIME after freezing, so its sizes belong to the time
  // that was on screen ("7:37 PM"); pinned, the wider "12:00 PM" wraps. Its label and the
  // timestamp around it size to their text instead.
  const TIMESTAMP = '[data-qa="timestamp_label"]';
  const showsTime = (el) =>
    el.matches?.(TIMESTAMP) ||
    [...(el.children ?? [])].some((child) => child.matches(TIMESTAMP) && el.children.length === 1);
  const sizeOverrides = (el, cs, parentStyle) => {
    if (showsTime(el)) {
      return {
        width: null,
        height: null,
        "min-width": null,
        "max-width": null,
        "flex-basis": null,
        "flex-grow": null,
        "flex-shrink": null,
      };
    }
    const out = {};
    const width = cs.getPropertyValue("width");
    if (/^[\d.]+px$/.test(width)) {
      let px = roundUpToUnit(Number.parseFloat(width));
      if (
        cs.display.endsWith("flex") &&
        cs.flexWrap !== "nowrap" &&
        cs.flexDirection.startsWith("row")
      ) {
        px += inFlowChildren(el).length / UNIT;
      }
      out.width = `${px}px`;
    }
    if (
      out.width &&
      parentStyle &&
      parentStyle.display.endsWith("flex") &&
      parentStyle.flexDirection.startsWith("row") &&
      cs.position !== "absolute" &&
      cs.position !== "fixed"
    ) {
      out["flex-basis"] = out.width;
      out["flex-grow"] = "0";
      out["flex-shrink"] = "0";
    }
    if (el.computedStyleMap && el.namespaceURI === "http://www.w3.org/1999/xhtml") {
      const map = el.computedStyleMap();
      if (String(map.get("height")) === "auto" && collapsesMargins(el, cs, parentStyle)) {
        out.height = null;
      }
      // A box that scrolls sideways and takes its height from its content (a code block, a
      // markdown table) grows by its horizontal scrollbar where scrollbars take room, and the
      // Builder's overlay scrollbars don't: frozen, its replay can't grow, the scrollbar eats into
      // the content and a vertical one appears. Leave its height to the content.
      if (String(map.get("height")) === "auto" && /^(auto|scroll)$/.test(cs.overflowX)) {
        out.height = null;
      }
      for (const prop of ["grid-template-rows", "grid-template-columns"]) {
        const value = String(map.get(prop));
        if (value !== "none") out[prop] = value;
      }
      // A flex or grid item's min-width/min-height defaults to `auto`, its content size; outside
      // such a container the same tag defaults to 0px. So an authored `min-width: 0` (Slack's
      // select input) equals the probe's default and was left out, and the replay fell back to
      // auto: an input's 20-character content width. Typed OM tells 0px authored from auto.
      if (parentStyle && /(flex|grid)$/.test(parentStyle.display)) {
        for (const prop of ["min-width", "min-height"]) {
          if (String(map.get(prop)) !== "auto") out[prop] = { keep: cs.getPropertyValue(prop) };
        }
      }
    }
    return out;
  };

  // A pseudo-element inherits from its host, not from a plain span: pass the host's computed style
  // as `host` so a value that differs from it (an icon's upright glyph in an italic <i>) is kept.
  // For an element, `host` is its parent and only inherited properties are compared. `overrides`
  // replaces computed values (see sizeOverrides): null leaves the property out, and `{ keep }`
  // writes the value down even when it equals the default.
  const diff = (cs, base, host, inheritedOnly = false, overrides = {}) => {
    const out = [];
    for (let i = 0; i < cs.length; i++) {
      const prop = cs[i];
      if (SKIP.test(prop)) continue;
      const override = overrides[prop];
      if (override === null) continue;
      if (typeof override === "object") {
        out.push(`${prop}:${override.keep}`);
        continue;
      }
      const value = override ?? cs.getPropertyValue(prop);
      if (
        value !== base[prop] ||
        (host && (!inheritedOnly || INHERITED.test(prop)) && value !== host.getPropertyValue(prop))
      ) {
        out.push(`${prop}:${value}`);
      }
    }
    // SKIP leaves outline-color out: it follows `color` on every element. An outline that's drawn
    // keeps its own, or it replays in the text colour (a focused plan pill's ring is Slack's blue).
    if (cs.getPropertyValue("outline-style") !== "none") {
      out.push(`outline-color:${cs.getPropertyValue("outline-color")}`);
    }
    return out.join(";");
  };

  // The snapshot travels through the clipboard and the console, which have turned every non-ASCII
  // character into "?" before, icon-font glyphs included. Keep the output pure ASCII.
  const NON_ASCII = /[\u0080-\u{10ffff}]/gu;
  const cssAscii = (css) => css.replace(NON_ASCII, (c) => `\\${c.codePointAt(0).toString(16)} `);
  const htmlAscii = (html) =>
    html.replace(NON_ASCII, (c) => `&#x${c.codePointAt(0).toString(16)};`);
  const jsonAscii = (json) =>
    json.replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

  // Transitions, animations, the cursor and pointer-events would only get in the way of a frozen
  // render, so SKIP keeps them out of the inlined styles. They're recorded per element in the meta
  // instead (keyed by data-ref), so a comparison can still check how Slack's elements move.
  const MOTION = [
    "transition-property",
    "transition-duration",
    "transition-timing-function",
    "transition-delay",
    "animation-name",
    "animation-duration",
    "animation-timing-function",
    "animation-delay",
    "animation-iteration-count",
    "animation-direction",
    "animation-fill-mode",
  ];
  const INHERITED_MOTION = ["cursor", "pointer-events"];
  const motion = {};
  const motionOf = (cs, base, parent) => {
    const out = {};
    for (const prop of MOTION) {
      const value = cs.getPropertyValue(prop);
      if (value !== base[prop]) out[prop] = value;
    }
    // Inherited: only where the element changes what it inherits, not on every descendant.
    for (const prop of INHERITED_MOTION) {
      const value = cs.getPropertyValue(prop);
      if (parent ? value !== parent.getPropertyValue(prop) : value !== base[prop])
        out[prop] = value;
    }
    return out;
  };

  // Some of a tag's defaults depend on what is around it, which a probe on its own can't show:
  // <code> in text of the browser's own size is 13px; a list in a list has no margin and another
  // marker. A value equal to both the probe's default and the parent's was left out, and the replay
  // drew the browser's instead. So the finished copy is built once more in the iframe, as it will
  // replay (REPLAY_RULES), and each value that comes out different is written down. They aren't
  // displayed and have no sources, so nothing loads. Beside what an element inherits, that is its
  // margins, and where a cell sits in its row, which it takes from the table's body.
  const CHECKED = new RegExp(`${INHERITED.source}|^(margin-|vertical-align)`);
  const keepLostValues = (roots) => {
    const holder = fdoc.createElement("div");
    holder.style.display = "none";
    fdoc.body.appendChild(holder);
    const check = (el, into) => {
      const copy = fdoc.createElementNS(el.namespaceURI, el.localName);
      for (const { name, value } of el.attributes)
        if (!/^(src|srcset|data|poster|href|xlink:href)$/.test(name))
          copy.setAttribute(name, value);
      if (el.localName === "a") copy.setAttribute("href", "#");
      into.appendChild(copy);
      const source = sourceOf.get(el);
      const live = win.getComputedStyle(source);
      const replayed = frame.contentWindow.getComputedStyle(copy);
      for (let i = 0; copy.style && i < live.length; i++) {
        const prop = live[i];
        if (SKIP.test(prop) || !CHECKED.test(prop)) continue;
        const value = live.getPropertyValue(prop);
        const other = replayed.getPropertyValue(prop);
        if (value === other || copy.style.getPropertyValue(prop)) continue;
        // An automatic margin has no length until it is laid out: only one the page set is lost.
        if (other === "auto" && String(source.computedStyleMap().get(prop)) === "auto") continue;
        const style = `${copy.getAttribute("style")};${prop}:${value}`;
        copy.setAttribute("style", style);
        el.setAttribute("style", style);
      }
      for (const child of el.children) check(child, copy);
    };
    for (const el of roots) check(el, holder);
  };

  const sourceOf = new Map();
  const pseudoRules = [];
  let refs = 0;
  const targetOf = new Map((options.targets ?? []).map(({ address, el }) => [el, address]));
  const targetRefs = {};
  // Every horizontal scroll container in the preview, in document order, with how wide its content
  // is, how wide it shows and how far it's scrolled: a frozen copy can't scroll, and these say
  // whether ours has the same minimum width and scrolls the same way. compare.ts also scrolls the
  // reference's copy back to `scrollLeft`.
  const scrollers = [];
  // A container that hides what it cuts off (`overflow: hidden`) still scrolls when the focus goes to
  // something past its edge, as a Home tab's container does for the menu of a wide image. Only one that
  // is scrolled is listed, apart from the containers a reader can scroll.
  const hiddenScrollers = [];
  // What is scrolled down, in the preview and in its layers: a list opened at its chosen option, or
  // moved by the arrow keys. What stands at its top isn't here.
  const scrolledDown = [];
  let inPreview = true;
  // A page without a base URL (about:blank) can't resolve a relative URL; keep it as written.
  const abs = (url) => {
    try {
      return new URL(url, win.location.href).href;
    } catch {
      return url;
    }
  };

  // The Builder's block chrome. It used to be found by its CSS module classes (`dragWrapper___5blE`,
  // `blockSidebar__z8zkg`); since December 2026 the Builder hashes them (`_5blEX`, `z8zkgf`), so it
  // is found by its attributes too: every block sits in a draggable group, whose content is one child
  // and whose sidebar, holding the "<Block> block options" drag handle, another.
  const chromeClass = (src, pattern) => [...src.classList].some((c) => pattern.test(c));
  const blockWrapper = (el) => !!el?.matches?.('[draggable="true"][role="group"]');
  const builderSidebar = (src) =>
    chromeClass(src, /^(blockSidebar|dropIndicator)/) ||
    (blockWrapper(src.parentElement) &&
      !!src.querySelector(':scope > button[aria-label$=" block options"]'));
  const builderWrapper = (src) =>
    chromeClass(src, /^(dragWrapper|blockContent)/) ||
    blockWrapper(src) ||
    (blockWrapper(src.parentElement) && !!src.querySelector(":scope > .p-bkb_preview__block"));

  const freeze = (src, parent) => {
    if (src.nodeType === win.Node.TEXT_NODE) return doc.createTextNode(src.data);
    if (src.nodeType !== win.Node.ELEMENT_NODE) return null;
    if (/^(script|style|link|noscript|template)$/i.test(src.localName)) return null;
    // Builder chrome (drag handles, block menus) isn't part of how Slack renders the message.
    if (builderSidebar(src)) return null;
    const cs = win.getComputedStyle(src);
    if (cs.display === "none") return null;

    const el = src.cloneNode(false);
    // Copy first: removing attributes mutates the live NamedNodeMap mid-iteration.
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name) || attr.name === "style") el.removeAttribute(attr.name);
    }
    if (el.localName === "img") {
      el.setAttribute("src", src.currentSrc || abs(src.getAttribute("src") || ""));
      el.removeAttribute("srcset");
      el.removeAttribute("loading");
    }
    if (el.localName === "a") el.setAttribute("href", abs(src.getAttribute("href") || "#"));
    // setAttribute would write a missing value as the text "undefined", which then paints.
    if (el.localName === "input" || el.localName === "textarea")
      el.setAttribute("value", typeof src.value === "string" ? src.value : "");
    // A click checks a radio or checkbox without touching its `checked` attribute; write down the
    // state on screen, or the reference draws the picked one empty.
    if (el.localName === "input" && (src.type === "radio" || src.type === "checkbox"))
      el.toggleAttribute("checked", src.checked);
    // A frozen field can't hold a text selection; record the focused field's so the comparison
    // can select it again (Slack selects a time picker's time when its list opens).
    if (src === doc.activeElement && src.selectionStart !== src.selectionEnd)
      el.setAttribute("data-sbk-selection", `${src.selectionStart} ${src.selectionEnd}`);
    sourceOf.set(el, src);
    const base = defaultsFor(src, cs.fontSize, parent?.fontSize, cs.direction);
    const overrides = sizeOverrides(src, cs, parent);
    // Chrome reports a line-clamped `display: -webkit-box` as `flow-root`, which doesn't clamp when
    // written back; keep the box the clamp needs.
    if (cs.getPropertyValue("-webkit-line-clamp") !== "none") overrides.display = "-webkit-box";
    el.setAttribute("style", diff(cs, base, parent, true, overrides));
    // On a screen with two device pixels to a CSS pixel a width can end on half a layout unit,
    // which the comparison's screen can't lay out: `style` holds it rounded up, and this keeps the
    // exact one (exactStarts.ts). The transform origin, half the width, tells that no transform is
    // in the measured one.
    const exact = src.getBoundingClientRect().width;
    if (
      overrides.width &&
      Math.abs(exact * UNIT - Math.round(exact * UNIT)) > 0.1 &&
      Math.abs(exact - Number.parseFloat(cs.transformOrigin) * 2) < 0.02
    )
      el.setAttribute("data-sbk-width", String(exact));
    // The Builder's draggable block wrapper transitions its selection highlight; that's the
    // Builder's motion, not Slack's.
    const builderChrome = builderWrapper(src);
    const moves = builderChrome ? {} : motionOf(cs, base, parent);
    if (Object.keys(moves).length > 0) {
      el.setAttribute("data-ref", String(++refs));
      motion[el.getAttribute("data-ref")] = moves;
    }
    if (targetOf.has(src)) {
      if (!el.hasAttribute("data-ref")) el.setAttribute("data-ref", String(++refs));
      targetRefs[targetOf.get(src)] = el.getAttribute("data-ref");
    }
    const hiddenScroller = cs.overflowX === "hidden" && Math.round(src.scrollLeft) !== 0;
    if (inPreview && (hiddenScroller || /^(auto|scroll)$/.test(cs.overflowX))) {
      if (!el.hasAttribute("data-ref")) el.setAttribute("data-ref", String(++refs));
      (hiddenScroller ? hiddenScrollers : scrollers).push({
        ref: el.getAttribute("data-ref"),
        scrollWidth: src.scrollWidth,
        clientWidth: src.clientWidth,
        scrollLeft: Math.round(src.scrollLeft),
      });
    }
    if (Math.round(src.scrollTop) !== 0) {
      if (!el.hasAttribute("data-ref")) el.setAttribute("data-ref", String(++refs));
      scrolledDown.push({
        ref: el.getAttribute("data-ref"),
        scrollHeight: src.scrollHeight,
        clientHeight: src.clientHeight,
        scrollTop: Math.round(src.scrollTop),
      });
    }

    for (const pseudo of ["::before", "::after"]) {
      const ps = win.getComputedStyle(src, pseudo);
      if (ps.content && ps.content !== "none" && ps.content !== "normal") {
        if (!el.hasAttribute("data-ref")) el.setAttribute("data-ref", String(++refs));
        const pseudoBase = defaultsFor(
          { namespaceURI: "http://www.w3.org/1999/xhtml", localName: "span" },
          ps.fontSize,
          cs.fontSize,
          ps.direction,
        );
        pseudoRules.push(
          cssAscii(
            `[data-ref="${el.getAttribute("data-ref")}"]${pseudo}{content:${ps.content};${diff(ps, pseudoBase, cs)}}`,
          ),
        );
      }
    }

    // A placeholder is painted in its ::placeholder colour, which an inline style can't set:
    // without a rule the frozen copy draws it in the browser's grey, rgb(117, 117, 117), in either
    // theme (Slack's is rgb(94, 93, 96) in the light one).
    if (/^(input|textarea)$/.test(src.localName) && src.getAttribute("placeholder")) {
      const ps = win.getComputedStyle(src, "::placeholder");
      if (!el.hasAttribute("data-ref")) el.setAttribute("data-ref", String(++refs));
      pseudoRules.push(
        `[data-ref="${el.getAttribute("data-ref")}"]::placeholder{color:${ps.color};` +
          `-webkit-text-fill-color:${ps.webkitTextFillColor};opacity:${ps.opacity}}`,
      );
    }

    for (const child of src.childNodes) {
      const frozen = freeze(child, cs);
      if (frozen) el.appendChild(frozen);
    }
    return el;
  };

  // The root replays inside a bare #sbk-reference, not inside Slack's app, so what it inherits
  // (Slack's font) is compared with the defaults, not with its parent, and written down.
  const frozen = freeze(root, null);
  inPreview = false;

  // What a control's state rules change, for the states real input can't hold through a snapshot
  // (a pressed button) and as facts beside the ones it can. A page script can't make `:active`
  // match, so the state is emulated: every rule whose selector has a state pseudo-class gets a
  // copy right after it, with the pseudo-class swapped for an attribute (`.c-button:active` ->
  // `.c-button[data-sbk-state~="active"]`). An attribute selector weighs what a pseudo-class does
  // and the copy sits where the rule does, so the cascade resolves as it would in that state,
  // against every competing rule. The attributes go where the browser would match: hover and
  // active on the control and its ancestors, focus and focus-visible on the control and
  // focus-within on its ancestors. The control's computed style is read with its transitions off
  // (through one more rule, so its style attribute isn't touched), and only the properties that
  // change are kept: resolved values, never Slack's CSS text. The
  // copies are removed and the page is left as it was.
  const STATES = {
    ":hover": [["hover"], ["hover"]],
    ":active": [
      ["hover", "active"],
      ["hover", "active"],
    ],
    ":focus": [["focus"], ["focus-within"]],
    ":focus-visible": [["focus", "focus-visible"], ["focus-within"]],
  };
  const STATE_PSEUDO = /:(hover|active|focus-visible|focus-within|focus)(?![\w-])/g;
  const stateFacts = (targets) => {
    const copies = [];
    const walk = (container) => {
      let rules;
      try {
        rules = container.cssRules;
      } catch {
        return; // A cross-origin sheet can't be read.
      }
      for (let i = 0; i < rules.length; i++) {
        const rule = rules[i];
        if (rule.selectorText === undefined) {
          if (rule.cssRules && rule.insertRule) walk(rule);
          continue;
        }
        STATE_PSEUDO.lastIndex = 0;
        if (!STATE_PSEUDO.test(rule.selectorText)) continue;
        const selector = rule.selectorText.replace(
          STATE_PSEUDO,
          (_, state) => `[data-sbk-state~="${state}"]`,
        );
        copies.push({ container, index: i, text: `${selector}{${rule.style.cssText}}` });
      }
    };
    for (const sheet of doc.styleSheets) walk(sheet);
    // Last first, so the indices of the rules still to copy don't move.
    const inserted = [];
    for (const { container, index, text } of copies.toReversed()) {
      try {
        container.insertRule(text, index + 1);
        inserted.push([container, container.cssRules[index + 1]]);
      } catch {
        // A selector the copy can't parse; that rule goes unrecorded.
      }
    }
    const read = (el) => {
      const cs = win.getComputedStyle(el);
      const out = {};
      for (let i = 0; i < cs.length; i++)
        if (!SKIP.test(cs[i])) out[cs[i]] = cs.getPropertyValue(cs[i]);
      return out;
    };
    // Transitions off on the control without touching its style attribute, which the page owns.
    const still = doc.createElement("style");
    still.textContent =
      "[data-sbk-still][data-sbk-still][data-sbk-still]{transition:none!important}";
    doc.head.append(still);
    const facts = new Map();
    try {
      for (const el of targets) {
        el.setAttribute("data-sbk-still", "");
        const base = read(el);
        const ancestors = [];
        for (let a = el.parentElement; a; a = a.parentElement) ancestors.push(a);
        const states = {};
        for (const [state, [own, chain]] of Object.entries(STATES)) {
          el.setAttribute("data-sbk-state", own.join(" "));
          for (const a of ancestors) a.setAttribute("data-sbk-state", chain.join(" "));
          const now = read(el);
          const changed = {};
          for (const [prop, value] of Object.entries(now))
            if (value !== base[prop]) changed[prop] = value;
          if (Object.keys(changed).length > 0) states[state] = changed;
          el.removeAttribute("data-sbk-state");
          for (const a of ancestors) a.removeAttribute("data-sbk-state");
        }
        read(el); // Settle the state off before the transition comes back.
        el.removeAttribute("data-sbk-still");
        facts.set(el, states);
      }
    } finally {
      still.remove();
      for (const [container, rule] of inserted) {
        const index = [...container.cssRules].indexOf(rule);
        if (index >= 0) container.deleteRule(index);
      }
    }
    return facts;
  };
  const stateStyles = {};
  if (options.stateStyles && options.targets?.length) {
    const facts = stateFacts(options.targets.map((t) => t.el));
    for (const { address, el } of options.targets) {
      const ref = targetRefs[address];
      const states = facts.get(el);
      if (ref && states && Object.keys(states).length > 0)
        stateStyles[ref] = { target: address, states };
    }
  }

  // An open menu, calendar or dialog: Slack mounts them in a .ReactModalPortal at the end of the
  // page, outside the preview. Each is frozen too, as a layer: a popover (anchored to a field) is
  // placed where it sat relative to the preview, so the reference shows both as they were laid
  // out; a dialog (centred in the window) is kept on its own, since its position says nothing.
  const origin = root.getBoundingClientRect();
  const visual = (content) => {
    let el = content;
    while (el) {
      const s = win.getComputedStyle(el);
      if (s.backgroundColor !== "rgba(0, 0, 0, 0)" || s.boxShadow !== "none") return el;
      el = el.firstElementChild;
    }
    return content;
  };
  const layers = [];
  // A Slack Kit modal (a chart's "View as table") has its own portal, .c-sk-modal_portal.
  for (const content of doc.querySelectorAll(
    ".ReactModalPortal .ReactModal__Content, .c-sk-modal_portal .ReactModal__Content",
  )) {
    if (content.getBoundingClientRect().height === 0) continue;
    const overlay = content.closest(".ReactModal__Overlay");
    // Slack's confirm dialog carries the role on the modal content itself.
    const DIALOG = '[role="dialog"], [role="alertdialog"]';
    // A selection dialog hands the role to the question it asks, which lies over it.
    const inside = content.matches(DIALOG) ? content : content.querySelector(DIALOG);
    const dialog = inside?.matches(".c-modal_speed_bump") ? content : inside;
    const kind = /popover/.test(overlay?.className ?? "") || !dialog ? "popover" : "dialog";
    const src = kind === "dialog" ? dialog : visual(content);
    const r = src.getBoundingClientRect();
    const el = freeze(src, null);
    // It was positioned by the portal; in the reference its layer places it. A dialog's max size is
    // relative to the window (Slack's confirm: max-width calc(100% - 32px)); in the reference it
    // would resolve against its wrapper, so its measured size stands instead.
    el.setAttribute(
      "style",
      `${el.getAttribute("style")};position:relative;inset:auto;margin:0;transform:none${
        kind === "dialog" ? ";max-width:none;max-height:none" : ""
      }`,
    );
    layers.push({
      kind,
      // A fullscreen modal is sized by the window (meta.window), so ours is drawn in one that size.
      ...(content.matches(".c-sk-modal--fullscreen") && { fullscreen: true }),
      x: Math.round(r.x - origin.x),
      y: Math.round(r.y - origin.y),
      width: Math.round(r.width),
      height: Math.round(r.height),
      el,
    });
  }
  keepLostValues([frozen, ...layers.map(({ el }) => el)]);
  frame.remove();

  // Pin the message timestamp so references don't change between captures. Only the timestamp:
  // a timepicker or datetimepicker shows a time too, and that one is part of the reference.
  for (const node of frozen.querySelectorAll('[data-qa="timestamp_label"]')) {
    node.textContent = FIXED_TIME;
  }

  const fontFaces = [];
  for (const sheet of doc.styleSheets) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of rules) {
      if (rule instanceof win.CSSFontFaceRule) {
        const base = sheet.href || win.location.href;
        fontFaces.push(
          rule.cssText.replace(
            /url\((['"]?)([^'")]+)\1\)/g,
            (_, q, u) => `url("${new URL(u, base).href}")`,
          ),
        );
      }
    }
  }

  // Slack registers its text fonts through the FontFace API, so they aren't in any stylesheet.
  const FONT_FILES = [
    [/lato-regular-/, "Slack-Lato", 400, "normal"],
    [/lato-bold-/, "Slack-Lato", 700, "normal"],
    [/lato-black-/, "Slack-Lato", 900, "normal"],
    [/lato-italic-(?!bold)/, "Slack-Lato", 400, "italic"],
    [/lato-italic-bold-/, "Slack-Lato", 700, "italic"],
    [/RobotoMono-Regular/, "Slack-Roboto-Mono", "100 700", "normal"],
  ];
  // The runner keeps the files the page loaded (`sbkResources`): Slack sometimes clears its own list.
  const listed = win.performance.getEntriesByType("resource").map(({ name }) => name);
  const files = [...new Set([...(win.sbkResources ?? []), ...listed])];
  // The page loads them in any order, and on some loads the italics without any text using them.
  const italic = [root, ...layers.map(({ el }) => el)]
    .flatMap((el) => [el, ...el.querySelectorAll("*")])
    .some((el) => win.getComputedStyle(el).fontStyle === "italic");
  for (const [pattern, family, weight, style] of FONT_FILES) {
    if (style === "italic" && !italic) continue;
    for (const name of files.filter((file) => pattern.test(file)).toSorted())
      fontFaces.push(
        `@font-face { font-family: ${family}; font-weight: ${weight}; font-style: ${style}; src: url("${name}") format("woff2"); }`,
      );
  }

  const rect = root.getBoundingClientRect();
  const rects = [...root.querySelectorAll(".p-bkb_preview__rendered-block")].map((n) => {
    const r = n.getBoundingClientRect();
    return {
      qa: n.getAttribute("data-qa"),
      blockId: n.getAttribute("data-block-id"),
      x: Math.round(r.x - rect.x),
      y: Math.round(r.y - rect.y),
      w: Math.round(r.width),
      h: Math.round(r.height),
    };
  });
  const meta = {
    capturedAt: new Date().toISOString(),
    source: win.location.href.split("#")[0],
    surface,
    payload: JSON.parse(decodeURIComponent(win.location.hash.slice(1)) || "null"),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    devicePixelRatio: win.devicePixelRatio,
    rects,
    motion,
    // The Builder's theme: a dark reference is compared with our dark theme. The toggle's label names
    // the theme it switches to; the html class can be missing once the toggle has been used.
    theme:
      doc.querySelector('[aria-label="Switch to light mode"]') ||
      /sk-client-theme--dark/.test(`${doc.documentElement.className} ${doc.body.className}`)
        ? "dark"
        : "light",
    layers: layers.map(({ el, ...box }) => box),
    // A fullscreen modal is sized by the window, and a centred dialog lands on the quarter pixel
    // its height leaves; compare.ts draws ours in a window this size.
    ...(layers.some((l) => l.kind === "dialog") && {
      window: { width: win.innerWidth, height: win.innerHeight },
    }),
    // How far the window reaches to the left and right of the preview's left edge, so a tooltip at
    // the window's edge can be told from one in its own place (hintedTooltip.ts).
    ...(layers.some((l) => l.kind === "popover") && {
      room: { left: -origin.x, right: win.innerWidth - origin.x },
    }),
    ...(Object.keys(targetRefs).length > 0 && { targets: targetRefs }),
    ...(scrollers.length > 0 && { scrollers }),
    ...(hiddenScrollers.length > 0 && { hiddenScrollers }),
    ...(scrolledDown.length > 0 && { scrolledDown }),
    ...(options.full && { full: options.full }),
    ...(Object.keys(stateStyles).length > 0 && { stateStyles }),
    ...(options.input && { input: options.input }),
    // The control that has focus, and whether the browser draws it as keyboard focus.
    ...(() => {
      const active = doc.activeElement;
      const hit = (options.targets ?? []).find(
        ({ el }) => active && active !== doc.body && (el === active || el.contains(active)),
      );
      // A list driven by aria-activedescendant keeps DOM focus on its field while the arrow keys
      // move the highlight: the highlighted option is recorded as `active`.
      const id = active?.getAttribute?.("aria-activedescendant");
      const highlighted = id && doc.getElementById(id);
      const lit =
        highlighted &&
        (options.targets ?? []).find(({ el }) => el === highlighted || el.contains(highlighted));
      // The field itself may be no target: a select's dialog has its own combobox, and only its
      // highlighted option is addressed.
      return hit || lit
        ? {
            focus: {
              ...(hit && { target: hit.address }),
              visible: active.matches(":focus-visible"),
              ...(lit && { active: lit.address }),
            },
          }
        : {};
    })(),
  };

  // The page behind the message: the first background around the preview. In the Builder's dark
  // theme the preview is transparent and the message card around it is rgb(26, 29, 33); in light
  // the card is white.
  const TRANSPARENT = "rgba(0, 0, 0, 0)";
  const backgroundOf = (el) => {
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const bg = win.getComputedStyle(node).backgroundColor;
      if (bg !== TRANSPARENT) return bg;
    }
    return TRANSPARENT;
  };
  const content = doc.querySelector(".p-bkb_preview__content");
  const bodyBg =
    content && win.getComputedStyle(content).backgroundColor !== TRANSPARENT
      ? win.getComputedStyle(content).backgroundColor
      : backgroundOf(root);
  // Popovers sit in #sbk-reference at their offset from the preview, above it as in Slack (a
  // hovered block has z-index 1); the page is padded so one that stuck out to the left of (or
  // above) the preview still lands on the page.
  const popovers = layers.filter((l) => l.kind === "popover");
  const dialogs = layers.filter((l) => l.kind === "dialog");
  const padLeft = Math.max(0, ...popovers.map((l) => -l.x));
  const padTop = Math.max(0, ...popovers.map((l) => -l.y));
  const layerHtml = popovers
    .map(
      (l) =>
        `<div data-sbk-layer="popover" style="position:absolute;z-index:1000;left:${l.x}px;top:${l.y}px">${l.el.outerHTML}</div>`,
    )
    .join("");
  const dialogHtml = dialogs
    .map((l) => `<div data-sbk-layer="dialog" style="width:max-content">${l.el.outerHTML}</div>`)
    .join("");
  const layout =
    popovers.length > 0
      ? `body{padding:${padTop}px 0 0 ${padLeft}px}\n#sbk-reference{position:relative}\n`
      : "";
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>reference</title>
<script type="application/json" id="sbk-reference-meta">${jsonAscii(JSON.stringify(meta).replace(/</g, "\\u003c"))}</script>
<style>
${cssAscii(fontFaces.join("\n"))}
html,body{margin:0;padding:0;background:${bodyBg === "rgba(0, 0, 0, 0)" ? "#fff" : bodyBg}}
#sbk-reference{width:${Math.round(rect.width)}px}
${layout}${pseudoRules.join("\n")}
</style></head>
<body><div id="sbk-reference">${htmlAscii(frozen.outerHTML)}${htmlAscii(layerHtml)}</div>${htmlAscii(dialogHtml)}</body></html>`;
};
