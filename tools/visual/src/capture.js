/* oxlint-disable no-unused-expressions -- this file is a bare function expression, evaluated in the page */
// Captures a list of references in Block Kit Builder, one after another. Paste it into the
// Builder's page verbatim, like snapshot.js (the Builder's CSP blocks eval), then:
//
//   window.sbkSnap = <snapshot.js>;
//   window.sbkCapture = <this file>;
//   const refs = await window.sbkCapture({ items: [{ name, payload }, ...], snap: window.sbkSnap });
//
// `name` is a reference name (names.ts): `<fixture>[@<interaction>][+mobile][+dark]`. For each
// item the runner sets the Builder's theme and preview width, loads the payload (switching the
// surface when it must), waits for the preview to settle, performs the interaction, snapshots, and
// closes whatever it opened. It resolves to `{ [name]: html }`, ready for import.ts.
//
// Interactions it performs itself, on the preview's FIRST control of the kind (as compare.ts
// replays them, states.ts): `open` (a select, time list, datepicker, datetime picker or overflow
// menu), `confirm` (the first button) and `dialog` (a section accessory's multi-select). Any other
// interaction (`expanded`, `sort-asc`, …) is left to whoever runs it: the runner sets
// `window.sbkCaptureWaiting` to the name and waits until `window.sbkCaptureReady = true`.
// The same goes when a scripted click doesn't open the control: perform it with a real click and
// set `sbkCaptureReady`.
//
// `substitute` maps placeholder strings in the payloads to the values the Builder should see, e.g. a
// fixture's placeholder Slack file URL to a real file's link kept in a git-ignored local file
// (tools/visual/README.md). Only the Builder sees the real value; import.ts redacts it again.
//
// Real input. `hover-<target>` and `focus-<target>` (names.ts, targets.ts) need input a script
// can't fake: the runner finds the control, scrolls it into view and sets `sbkCaptureWaiting` to an
// instruction (`{ name, do: "hover", target, x, y, box }`, viewport CSS pixels; `{ do: "key", key:
// "Tab" }`). Whoever drives the browser performs it with real input and leaves the pointer where it
// is; the runner sees the state hold (`:hover`, `:focus-visible`) and continues by itself, and
// checks it still holds after the snapshot. `submit-errors` presses a modal's submit. A control
// that isn't there yet gets `lookup` ms to appear (a contact card renders late).
//
// Behaviour probes. An item with a `probe` (`{ steps, snapshot? }`, probes.ts) runs its steps on the
// preview, each with real input by default (the same instructions; `real: false` dispatches scripted
// events instead), and records what `observe` (observe.js, pasted as `window.sbkObserve`) sees before
// the first step and after each. With `snapshot: true` it ends with a reference under its name.
// With `holdActions: true` the Builder's blocks.actionsPreview requests wait until the probe ends,
// so the spinner an action shows while the app answers stays up (below).
//
// Actions Preview. Before and after each interaction or step the runner reads the payload Block Kit
// Builder's Actions Preview shows (`actions`, a function returning its text, overrides the reader);
// a new one is recorded for the interaction, and for each probe step.
//
// Each rest capture also records its controls' state styles (snapshot.js); `stateStyles: false`
// skips them.
//
// It resolves to `{ [name]: html }` for references, as before. Everything it recorded,
// `{ references, actions, behaviour }`, is kept on `window.sbkCaptureOutput`, and with
// `download: "<session>"` saved as `block-kit-refs-<session>.json` (`-partial` when the run stopped
// on an error) for `bun tools/visual/src/import.ts <file>`.
// Each entry is also written to IndexedDB as it's recorded; a call with no items in a fresh tab
// restores them (below).
async ({
  items,
  snap,
  adapter,
  observe,
  actions: readActionsText,
  download,
  real = true,
  allowUrls = false,
  reset = false,
  stateStyles = true,
  chipTimeout = 30_000,
  lookup = 5000,
  patience = 15_000,
  settle = 1000,
  timeout = 120_000,
  viewport = 1440,
  substitute = {},
}) => {
  const win = window;
  const doc = document;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Whether the page renders frames: four animation frames within 300ms (a page that renders
  // gets about 18, one in a covered window at most one).
  const rendering = () =>
    new Promise((resolve) => {
      let frames = 0;
      const timer = setTimeout(() => resolve(false), 300);
      const frame = () => {
        if (++frames < 4) win.requestAnimationFrame(frame);
        else {
          clearTimeout(timer);
          resolve(true);
        }
      };
      win.requestAnimationFrame(frame);
    });

  // For a driver that follows the instructions: resolves with the next instruction after
  // `prevSeq` (`{ seq, instruction, screen }`, `screen` being its x, y and box times `scale`, for
  // screenshot coordinates), with `{ done: true, error }` once the run has finished, or with
  // `{ timeout: true }` after `timeoutMs`. A plain-string instruction (a fixture-specific state)
  // comes as `{ do: "manual", name }`: perform it, then set sbkCaptureReady.
  win.sbkAwaitInstruction = (prevSeq, timeoutMs = 60_000, scale = 1) =>
    new Promise((resolve) => {
      const t0 = performance.now();
      const scaled = (v) => (typeof v === "number" ? Math.round(v * scale) : v);
      const tick = () => {
        const waiting = win.sbkCaptureWaiting;
        const seq = win.sbkCaptureSeq;
        if (waiting !== undefined && seq !== prevSeq) {
          const instruction =
            typeof waiting === "string" ? { seq, do: "manual", name: waiting } : waiting;
          const { x, y, box } = instruction;
          resolve({
            seq,
            instruction,
            ...(x !== undefined && {
              screen: {
                x: scaled(x),
                y: scaled(y),
                ...(box && {
                  box: {
                    x: scaled(box.x),
                    y: scaled(box.y),
                    width: scaled(box.width),
                    height: scaled(box.height),
                  },
                }),
              },
            }),
          });
        } else if (!win.sbkCaptureRunning) resolve({ done: true, error: win.sbkCaptureError });
        else if (performance.now() - t0 > timeoutMs) resolve({ timeout: true, seq: prevSeq });
        else setTimeout(tick, 100);
      };
      tick();
    });
  win.sbkCaptureRunning = true;
  win.sbkCaptureError = undefined;
  // A run that stops before it starts isn't running.
  const refuse = (message) => {
    win.sbkCaptureRunning = false;
    win.sbkCaptureError = message;
    throw new Error(message);
  };

  // What was captured survives the Builder tab: besides the window's copy, every reference,
  // payload and behaviour recording is written to this origin's IndexedDB (database
  // `sbk-capture`, store `records`, one record per `<section>/<name>`, its JSON) as soon as it's
  // recorded, so a write stays small and a crash loses at most the item in progress. A database
  // left without the store (an earlier version, or one created at version 1 with no store, as a
  // Builder run found) is upgraded until it has it; the old single-record `output` store is moved
  // into records. A failed write sets `window.sbkCapturePersistError` and is logged. In a fresh tab,
  // `await sbkCaptureRestore()` (or a capture call with no items) loads it all again, and
  // `sbkCaptureJson()` returns it.
  const DB = "sbk-capture";
  const STORE = "records";
  const SECTIONS = ["references", "actions", "behaviour"];
  const openDb = (version) =>
    new Promise((resolve, reject) => {
      const request =
        version === undefined ? win.indexedDB.open(DB) : win.indexedDB.open(DB, version);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        if (!db.objectStoreNames.contains("output")) return;
        // The earlier format: everything in one record.
        const tx = request.transaction;
        const old = tx.objectStore("output").get("output");
        old.onsuccess = () => {
          const value = old.result;
          for (const section of SECTIONS)
            for (const [name, entry] of Object.entries(value?.[section] ?? {}))
              tx.objectStore(STORE).put(JSON.stringify(entry), `${section}/${name}`);
          db.deleteObjectStore("output");
        };
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error(`${DB} is open in another tab; close it`));
    });
  let dbPromise;
  const idb = () =>
    (dbPromise ??= (async () => {
      let db = await openDb();
      if (!db.objectStoreNames.contains(STORE)) {
        const next = db.version + 1;
        db.close();
        db = await openDb(next);
      }
      // Another tab upgrading the database closes this connection; open it again next time.
      db.onversionchange = () => {
        db.close();
        dbPromise = undefined;
      };
      return db;
    })().catch((error) => {
      dbPromise = undefined;
      throw error;
    }));
  const request = (mode, act) =>
    idb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, mode);
          const req = act(tx.objectStore(STORE));
          tx.oncomplete = () => resolve(req?.result);
          tx.onerror = () => reject(tx.error ?? req?.error);
          tx.onabort = () => reject(tx.error ?? new Error("the write was aborted"));
        }),
    );
  const persistFailed = (what, error) => {
    win.sbkCapturePersistError = `${what}: ${error?.name ?? ""} ${error?.message ?? error}`.trim();
    console.error("capture.js couldn't persist", what, error);
  };
  const pending = [];
  /** Records an entry on the window and writes it to IndexedDB (awaited by `flush`). */
  const record = (section, name, value) => {
    win.sbkCaptureOutput[section][name] = value;
    let json;
    try {
      json = JSON.stringify(value);
    } catch (error) {
      persistFailed(`${section}/${name}`, error);
      return;
    }
    pending.push(
      request("readwrite", (store) => store.put(json, `${section}/${name}`)).catch((error) =>
        persistFailed(`${section}/${name}`, error),
      ),
    );
  };
  const flush = () => Promise.all(pending.splice(0));
  win.sbkCaptureRestore = async () => {
    const out = { references: {}, actions: {}, behaviour: {} };
    try {
      const [keys, values] = await Promise.all([
        request("readonly", (store) => store.getAllKeys()),
        request("readonly", (store) => store.getAll()),
      ]);
      keys.forEach((key, i) => {
        const at = key.indexOf("/");
        const section = key.slice(0, at);
        if (out[section]) out[section][key.slice(at + 1)] = JSON.parse(values[i]);
      });
    } catch (error) {
      persistFailed("restore", error);
    }
    win.sbkCaptureOutput = out;
    return Object.fromEntries(SECTIONS.map((s) => [s, Object.keys(out[s]).length]));
  };
  win.sbkCaptureReset = async () => {
    win.sbkCaptureOutput = { references: {}, actions: {}, behaviour: {} };
    await request("readwrite", (store) => store.clear()).catch((error) =>
      persistFailed("reset", error),
    );
  };
  // The clipboard has turned non-ASCII into "?" before; this JSON is pure ASCII.
  win.sbkCaptureJson = () =>
    JSON.stringify(win.sbkCaptureOutput).replace(
      /[\u0080-\uffff]/g,
      (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
  // A tab that hasn't recorded anything yet picks up what an earlier tab persisted.
  if (!win.sbkCaptureOutput) await win.sbkCaptureRestore();
  // No items: only restore.
  if (!items?.length) {
    win.sbkCaptureRunning = false;
    return {};
  }

  // targets.ts, inlined (targets.test.ts keeps the selectors in step): the preview's controls by
  // address, `<kind>-<n>`, the nth outermost match of the kind's selector.
  const SLACK = {
    button:
      'button.c-button:not([aria-label^="More options"]):not(.p-bkb_preview_modal__submit):not(.p-bkb_preview_modal__cancel):not(.c-fieldset > button):not(:has([data-qa="bk-multi_select_input"]))',
    overflow: 'button[aria-label^="More options"]',
    field:
      '.c-select_input, [role="combobox"], .c-date_picker_input, button.c-button:has([data-qa="bk-multi_select_input"])',
    checkbox: "input.c-input_checkbox",
    radio: "input.c-input_radio",
    input:
      'input[class*="p-block_kit_"][class*="_input_element"], textarea[class*="p-block_kit_"], input[data-qa="block-kit-number-input-element"], input.c-input_text[type="email"], input.c-input_text[type="url"], input.c-input_text:not([type]):not(.c-select_input):not(.c-date_picker_input):not(.c-date_picker__select_input):not([role="combobox"]), input.c-input_text[type="text"]:not(.c-select_input):not(.c-date_picker_input):not(.c-date_picker__select_input):not([role="combobox"]), textarea.c-input_textarea',
    submit: ".p-bkb_preview_modal__submit",
    cancel: ".p-bkb_preview_modal__cancel",
    link: "a.c-link.c-link--underline, .p-rich_text_section a.c-link",
    mention: '.c-member_slug, .c-mrkdwn__broadcast, .c-missing_text, [class*="c-missing_channel"]',
    card: '[class^="card__"], [class*=" card__"], [data-qa="bk_card_block"]',
    arrow: 'button[aria-label="Previous slide"], button[aria-label="Next slide"]',
    menu: '[data-qa="more_attachment_actions"], .c-message_actions__group .c-message_actions__button[aria-label="More actions"]',
    column: '[role="columnheader"] button',
    cell: '[data-qa="data-table-expandable-cell"]',
    cellexpand: '[data-qa="data-table-expandable-cell"] button[aria-label="Expand cell"]',
    page: '[data-qa^="c-pagination_"]',
    more: '.p-section_block [data-qa="show_more_button"], .p-section_block__show_more',
    action: '.c-message_actions__group .c-message_actions__button:not([aria-label="More actions"])',
    option: '.ReactModalPortal [role="option"]',
    menuitem: '.ReactModalPortal [role="menuitem"], .ReactModalPortal [role="menuitemradio"]',
    confirm: '.ReactModalPortal [data-qa="dialog_go"], .c-sk-modal_portal [data-qa="dialog_go"]',
    deny: '.ReactModalPortal [data-qa="dialog_cancel"], .c-sk-modal_portal [data-qa="dialog_cancel"]',
    close: '.c-sk-modal_portal [data-qa="sk_close_modal_button"]',
    richtext: '.ql-editor[role="textbox"]',
    file: ".p-block_kit_input_block .c-fieldset > button.c-button",
    icon: '[data-qa="bk_icon_button"]',
    feedback: '[data-qa^="bk_feedback_button_"]',
    collapse: '[data-qa="bk_container_block_header"]',
    pill: '[class*="toggleBarButton"], [data-qa="bkb_block_name"] [role="group"]:not([data-qa]) > button.c-button-unstyled[aria-expanded]',
    task: '[class*="taskHeaderCollapsible"], [data-qa="task-item"] button.c-button-unstyled[aria-expanded]',
    contact: '[data-qa="bk_contact_card_block"]',
    expand:
      '.c-expandable_trigger[aria-label="image"], button[aria-label="Image preview"][data-qa-expandable-trigger-key]',
    source: '[data-qa="source"] a.c-link',
    sender: ".p-bkb_preview__app_name",
    time: ".c-timestamp",
    scroller: "@scroller",
    video: ".p-video_overlay__button",
    tooltip: '[role="tooltip"], .c-tooltip',
    chip: ".c-token",
    remove: '.c-token [data-qa="token_remove_icon"]',
    entity: ".p-rich_text_slug",
    date: ".c-mrkdwn__date",
    emoji: ".c-emoji",
    copy: '.c-mrkdwn__pre button[aria-label="Copy"]',
  };
  // Counted in the open layers, not the preview (targets.ts LAYER_KINDS).
  const LAYER_KINDS = ["option", "menuitem", "confirm", "deny", "close", "tooltip", "remove"];
  const target = (address) => {
    const match = /^([a-z]+)-([1-9]\d*)$/.exec(address);
    return match && SLACK[match[1]] ? { kind: match[1], index: Number(match[2]) } : undefined;
  };
  const outermost = (els) => els.filter((el) => !els.some((o) => o !== el && o.contains(el)));
  // The scroller kind isn't a selector: a block that overflows the way it scrolls (targets.ts).
  const scrolls = (el) => {
    const cs = win.getComputedStyle(el);
    return (
      (/^(auto|scroll)$/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1) ||
      (/^(auto|scroll)$/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1)
    );
  };
  const controls = (root, kind) => {
    const scope = LAYER_KINDS.includes(kind) ? doc : root;
    if (SLACK[kind] === "@scroller")
      return outermost([...(scope?.querySelectorAll("*") ?? [])].filter(scrolls));
    return outermost([...(scope?.querySelectorAll(SLACK[kind]) ?? [])]);
  };
  const allControls = (root) =>
    Object.keys(SLACK).flatMap((kind) =>
      controls(root, kind).map((el, i) => ({ address: `${kind}-${i + 1}`, el })),
    );

  // names.ts, inlined: this file runs in the Builder without imports.
  const parse = (name) => {
    const [fixture, suffix] = name.split("@");
    const tokens = suffix ? suffix.split("+") : [];
    const interaction =
      tokens[0] && !["mobile", "full", "dark"].includes(tokens[0]) ? tokens[0] : undefined;
    const input = /^(hover|focus)-(.*)$/.exec(interaction ?? "");
    if (input && !target(input[2]))
      throw new Error(`${name}: ${input[2]} isn't a control address (targets.ts)`);
    const parsed = {
      fixture,
      interaction,
      theme: tokens.includes("dark") ? "dark" : "light",
      mobile: tokens.includes("mobile"),
      full: tokens.includes("full"),
    };
    const canonical = [
      interaction,
      parsed.mobile && "mobile",
      parsed.full && "full",
      parsed.theme === "dark" && "dark",
    ].filter(Boolean);
    if ((canonical.length ? `${fixture}@${canonical.join("+")}` : fixture) !== name)
      throw new Error(`${name} is not a canonical reference name (see names.ts)`);
    return parsed;
  };

  // A scripted press; React's menus listen for mousedown as well as click.
  // A real click also focuses what it lands on when mousedown isn't cancelled; a dispatched one
  // doesn't, and an open select then lacks the focus ring Slack draws around it.
  const FOCUSABLE =
    'input, textarea, select, button, a[href], [tabindex], [contenteditable="true"]';
  const press = (el) => {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, view: win });
      if (!el.dispatchEvent(event) || type !== "mousedown") continue;
      el.closest?.(FOCUSABLE)?.focus({ preventScroll: true });
    }
  };

  const PREVIEWS = ".p-bkb_preview__message, .p-bkb_preview_modal, .p-bkb_app_home";
  // The Builder has a preview of its own for an attachment, which draws the first one and nothing
  // else of the message. Its Message Preview leaves attachments out (25 December 2026).
  const surfaceOf = (payload) =>
    payload?.type === "modal" || payload?.type === "home"
      ? payload.type
      : !payload?.blocks && payload?.attachments?.length > 0
        ? "attachment"
        : "message";
  // What is captured with the preview at its full width: an attachment, and a message or App Home
  // whose fixture is in `extra/wide`, for what shows only there (a carousel is at most 460px wide,
  // more than a message of 512px has room for). A modal is as wide in any window.
  const wantsFullWidth = () => {
    const surface = surfaceOf(loaded.payload);
    return (
      surface === "attachment" || (surface !== "modal" && loaded.name.startsWith("extra/wide/"))
    );
  };
  const preview = () => doc.querySelector(PREVIEWS);
  // Where Slack mounts what opens over the page: menus, lists and confirm dialogs in the first, a
  // Slack Kit modal (a chart's "View as table") in the second, and since 28 December 2026 its
  // selection dialog too, whose list is still in the first.
  const LAYERS = ".ReactModalPortal, .c-sk-modal_portal";
  const inLayers = (selector) =>
    [...doc.querySelectorAll(LAYERS)].flatMap((layer) => [...layer.querySelectorAll(selector)]);
  const popoverOpen = () =>
    inLayers(".ReactModal__Content").some((c) => c.getBoundingClientRect().height > 0);

  // The real Builder, as measured in it (October 2026): its JSON editor is a CodeMirror; the surface
  // and preview-size menus are comboboxes that only open on a key press (a scripted click is
  // ignored), listing `[role=option]` items; changing the surface can raise an "Are you sure?"
  // alertdialog; the theme toggle is labelled with the theme it switches to. A test passes a
  // stand-in.
  const pick = async (qa, label) => {
    const box = doc.querySelector(`[data-qa="${qa}"]`);
    if (!box) throw new Error(`the Builder has no ${qa}`);
    box.focus();
    box.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowDown",
        keyCode: 40,
        bubbles: true,
        cancelable: true,
      }),
    );
    await sleep(500);
    const option = [...doc.querySelectorAll("[role=option]")].find((o) =>
      label.test(o.textContent.trim()),
    );
    if (!option) throw new Error(`no ${label} option in ${qa}`);
    press(option);
    await sleep(600);
    // Changing the surface asks before dropping blocks the new surface doesn't support.
    const sure = [
      ...doc.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button'),
    ].find((b) => b.textContent.trim() === "I’m Sure" || b.textContent.trim() === "I'm Sure");
    if (sure) {
      press(sure);
      await sleep(600);
    }
    return box.textContent.trim();
  };
  // The divider between the Builder's panes is a slider moved with the keyboard: 2% a press, and End
  // for the widest preview (measured on 25 December 2026). Its value is the preview's share.
  const splitPanes = async (full) => {
    const slider = doc.querySelector('input[aria-label="Resize preview and code editor"]');
    if (!slider) {
      if (full) throw new Error("the Builder has no divider between its panes to move");
      return;
    }
    const share = () => Number(slider.getAttribute("aria-valuenow"));
    /** Whether the press moved the divider. */
    const press = async (key) => {
      const before = share();
      slider.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      for (let i = 0; i < 25 && share() === before; i++) await sleep(20);
      return share() !== before;
    };
    const stays = (wanted) =>
      new Error(`the divider between the Builder's panes stays at ${share()}%, not ${wanted}`);
    if (full) {
      await press("End");
      if (share() <= 50) throw stays("at its end");
      return;
    }
    // Steps of 2% pass 50 from an odd value; its end is an even one.
    if (share() % 2 === 1) await press("End");
    for (let i = 0; i < 50 && share() !== 50; i++)
      if (!(await press(share() < 50 ? "ArrowRight" : "ArrowLeft"))) break;
    if (share() !== 50) throw stays("50%");
  };
  /** The width the preview would have with all the room it can use: its card has a widest size. */
  const fullWidth = (root) => {
    for (let card = root.parentElement; card; card = card.parentElement) {
      const widest = /^([\d.]+)px$/.exec(win.getComputedStyle(card).maxWidth)?.[1];
      if (widest)
        return Math.round(
          Number(widest) - card.getBoundingClientRect().width + root.getBoundingClientRect().width,
        );
    }
    return undefined;
  };
  const builder = adapter ?? {
    async load(payload) {
      // The editor is the Payload tab's; Actions Preview shows its own CodeMirror in its place.
      await showTab("Payload");
      const cm = doc.querySelector(".CodeMirror").CodeMirror;
      const kind = surfaceOf(payload);
      const LABEL = {
        message: /^Message/,
        attachment: /^Attachment/,
        modal: /^Modal/,
        home: /^App Home/,
      };
      const surface = () =>
        doc.querySelector('[data-qa="bkb-surface-select-button"]').textContent.trim();
      if (!LABEL[kind].test(surface())) {
        await pick("bkb-surface-select-button", LABEL[kind]);
        if (!LABEL[kind].test(surface())) throw new Error(`couldn't switch the Builder to ${kind}`);
      }
      await splitPanes(wantsFullWidth());
      cm.setValue(JSON.stringify(payload, null, 2));
    },
    // The toggle reads "Switch to dark mode" while the Builder is light.
    theme: () => (doc.querySelector('[aria-label="Switch to light mode"]') ? "dark" : "light"),
    async setTheme(theme) {
      doc.querySelector(`[aria-label="Switch to ${theme} mode"]`)?.click();
      await sleep(800);
    },
    previewSize: () =>
      doc.querySelector('[data-qa="bkb-preview-select-button"]')?.textContent.trim() === "Mobile"
        ? "mobile"
        : "desktop",
    async setPreviewSize(size) {
      await pick("bkb-preview-select-button", size === "mobile" ? /^Mobile$/ : /^Desktop$/);
      await sleep(400);
    },
  };

  // The payload the Builder was last given, and Slack's server's last check of each payload (the
  // Builder asks it with blocks.format), by payload: `asked`, then its `answer`. A payload that was
  // only loaded, or on the page before this run, has neither.
  let loaded = { name: "", payload: undefined };
  const checks = new Map();
  const load = async (name, payload) => {
    loaded = { name, payload };
    if (!checks.has(payloadKey(payload))) checks.set(payloadKey(payload), {});
    await builder.load(payload);
  };
  /**
   * Why the preview doesn't show the payload the Builder was given, and how long that has to stay so
   * before it counts. As measured on 23 December 2026, the Builder keeps the preview it had, drawn
   * again with other markup, in two cases: under a red alert when the payload is invalid, and
   * without a word when Slack's server fails on it, after asking it three times in 13 seconds. The
   * alert of an earlier payload stays up for about 100ms after the URL has the next one.
   */
  const notDrawn = (root) => {
    const { payload } = loaded;
    if (payload === undefined || !sameJson(shown(), payload)) return undefined;
    const answer = checks.get(payloadKey(payload))?.answer;
    if (!answer?.ok) {
      const alert = [...doc.querySelectorAll(".c-alert--level_error")].find(
        (el) => !root.contains(el) && !el.closest(LAYERS),
      );
      const message = alert?.textContent
        .trim()
        .replace(/^There[’']s an issue with your JSON: /, "");
      if (message) return { text: `the Builder rejected the payload: ${message}`, wait: settle };
      if (answer)
        return {
          text: `Slack's server didn't check the payload: ${answer.error}`,
          wait: patience,
        };
    }
    // A payload without blocks is meant to be empty; one with blocks isn't.
    const list = root.querySelector(".p-sui-bkb_previews-blocks");
    const blocks = payload.blocks ?? payload.attachments?.[0]?.blocks;
    if (blocks?.length > 0 && list && !list.querySelector('[data-qa="bkb_block_name"]'))
      return { text: "the Builder drew none of the payload's blocks", wait: patience };
    return undefined;
  };

  // Waits until the preview's HTML stops changing, its images have loaded and its contact cards
  // and mentions have found their members. When it gives up it says what it last saw, so a stuck
  // load can be told from a preview that keeps changing.
  const settled = async (before) => {
    let html = "";
    let since = 0;
    let t0 = performance.now();
    let why = "there was no preview";
    let problem;
    let problemSince = 0;
    while (performance.now() - t0 < 60_000) {
      await sleep(Math.min(250, settle || 1));
      // macOS pauses a hidden tab; wait it out rather than time out.
      if (doc.visibilityState === "hidden") {
        t0 = performance.now();
        since = 0;
        problem = undefined;
        continue;
      }
      const root = preview();
      const now = root ? root.innerHTML : "";
      if (!root) continue;
      const undrawn = adapter ? undefined : notDrawn(root);
      if (undrawn?.text !== problem) {
        problem = undrawn?.text;
        problemSince = performance.now();
      }
      if (undrawn) {
        why = undrawn.text;
        if (performance.now() - problemSince >= undrawn.wait)
          throw new Error(`${loaded.name}: ${undrawn.text}`);
        continue;
      }
      const check = checks.get(payloadKey(loaded.payload));
      const checking = !adapter && check?.asked && !check.answer;
      if (checking || root.querySelector(".p-bkb_preview__block--is_loading")) {
        why = "the Builder was still loading the payload";
        since = 0;
        html = "";
        continue;
      }
      if (now === before) {
        why = "it still showed the previous payload (the Builder didn't take the new one)";
        continue;
      }
      if (root.innerText.includes("switch")) {
        why = 'it showed the Builder\'s "switch" notice';
        continue;
      }
      if (now !== html) {
        html = now;
        since = performance.now();
        why = "its HTML kept changing";
        continue;
      }
      if (performance.now() - since >= settle) {
        // A contact card shows a placeholder for its member while Slack looks them up, which can
        // outlast the settle time; it then shows the card or "This content could not be displayed."
        if (
          root.querySelector('[data-qa="bk_contact_card_block"] [data-qa="member_name__missing"]')
        ) {
          why = "a contact card never finished looking up its member";
          continue;
        }
        // A mention or a select of a member is a loading bar until Slack knows them, or knows that
        // they don't exist (`c-missing_text--non-existent`).
        if (root.querySelector(".c-missing_text--unknown")) {
          why = "a member was never found or given up on";
          continue;
        }
        if ([...root.querySelectorAll("img")].every((i) => i.complete)) return;
        why = "an image never finished loading";
      }
    }
    throw new Error(`the preview never settled: ${why}`);
  };

  const OPENERS = {
    // A section accessory's multi-select has no select input: its c-button opens Slack's selection
    // dialog, which is what its @open shows (ours opens its dialog there too).
    open: '.c-select_input, [role="combobox"], .c-date_picker_input, button[aria-label^="More options"], button.c-button:has([data-qa="bk-multi_select_input"])',
    confirm: "button.c-button, .c-button",
    // As measured: Slack draws a section accessory's multi-select as a c-button holding the
    // placeholder, which opens the dialog.
    dialog:
      '[class*="accessory"] .c-select_input, [class*="accessory"] [role="combobox"], [class*="accessory"] button.c-button:has([data-qa="bk-multi_select_input"])',
  };
  const opened = (interaction) =>
    interaction === "open"
      ? popoverOpen()
      : inLayers('[role="dialog"], [role="alertdialog"]').length > 0;
  // A hidden tab pauses the clock, as it pauses the page. A hidden tab's timers are throttled, so
  // a wait may not poll while hidden at all: the time spent hidden is counted from
  // visibilitychange instead, and left out of every timeout.
  const hidden = (win.sbkCaptureHidden ??= { total: 0, since: undefined });
  if (!win.sbkCaptureHiddenListener) {
    win.sbkCaptureHiddenListener = () => {
      if (doc.visibilityState === "hidden") hidden.since = performance.now();
      else if (hidden.since !== undefined) {
        hidden.total += performance.now() - hidden.since;
        hidden.since = undefined;
      }
    };
    doc.addEventListener("visibilitychange", win.sbkCaptureHiddenListener);
  }
  const hiddenMs = () =>
    hidden.total + (hidden.since !== undefined ? performance.now() - hidden.since : 0);
  const waitFor = async (name, done) => {
    const t0 = performance.now();
    const h0 = hiddenMs();
    while (!done()) {
      if (performance.now() - t0 - (hiddenMs() - h0) > timeout)
        throw new Error(`${name}: timed out waiting for the interaction`);
      await sleep(250);
    }
  };

  // References are captured with the Builder's panes split at half: a message 512px wide (400px in
  // the Mobile preview), a modal 520px, App Home 512px. An attachment and a fixture in `extra/wide`
  // are captured with the preview at its full width, 660px (wantsFullWidth). A window a few pixels off 1440 still
  // gets those, but a narrower one (or DevTools' device mode) squeezes the preview, so each capture
  // is checked against them below rather than the window against an exact width.
  const PREVIEW_WIDTH = { message: 512, modal: 520, home: 512 };
  const FULL_WIDTH = 660;
  /**
   * Stops when the preview of the payload it was given isn't as wide as its references are. The
   * replay of a probe draws ours at the same widths (probes.ts, replayWidth).
   */
  const checkWidth = (refName, width, mobile) => {
    const wide = wantsFullWidth() && !mobile;
    const expected = mobile ? 400 : wide ? FULL_WIDTH : PREVIEW_WIDTH[surfaceOf(loaded.payload)];
    if (width === expected) return;
    const full = wide && preview() && fullWidth(preview());
    const why = !wide
      ? "The Builder remembers where its code and preview panes were split: run " +
        `localStorage.setItem("bkb_layout", JSON.stringify({ codePaneRatio: 0.5 })) and ` +
        "reload, keep the window 1440px wide (DevTools' device mode off), then capture again"
      : full === expected
        ? "The Builder's card can be wider: make the window wider, then capture again"
        : "Slack changed the card around the preview: measure its full width again";
    throw new Error(
      `${refName}: the Builder's preview is ${width}px wide, not ${expected}px. ${why}`,
    );
  };
  if (!adapter && viewport && win.innerWidth < viewport - 8)
    refuse(
      `make the window wider: the viewport is ${win.innerWidth}px, the preview needs about ${viewport}px`,
    );

  // Late in a long session the Builder can load a stylesheet that repeats rules it already has.
  // Repeating a rule moves it later in the cascade, so it can win where it lost on a fresh page:
  // `.c-date_time_picker { margin: 0 -8px }` came after `.p-block_kit_datetime_picker { margin: 0 }`
  // and shifted every datetime picker 8px. The page's own sheets are inventoried on the first call
  // (kept on the window, since a runner calls this once per item); a sheet that appears later may
  // add rules, and the rules it repeats are kept as suspects.
  //
  // A repeat only matters where it changes a style: rendering a chart, for one, loads a sheet that
  // repeats hundreds of the message chrome's rules on a fresh load. So before and after each
  // snapshot the suspects that match an element in the preview or an open layer are taken out for
  // a moment, the properties they set are read on those elements without them and with them, and
  // the capture stops only where a value differs: the cascade it would freeze isn't the one a
  // fresh page has. Transitions are off while reading, so the values are final.
  const ruleList = (rule) => rule.parentRule ?? rule.parentStyleSheet;
  const declarations = (sheet) => {
    const found = [];
    const walk = (rules, context) => {
      for (const rule of rules) {
        if (rule.selectorText !== undefined && rule.style)
          found.push({
            rule,
            keys: [...rule.style].map((p) => `${context}${rule.selectorText} { ${p}`),
          });
        else if (rule.cssRules) walk(rule.cssRules, `${context}@${rule.conditionText ?? ""} `);
      }
    };
    try {
      walk(sheet.cssRules, "");
    } catch {
      // A cross-origin sheet can't be read; there's nothing to compare.
    }
    return found;
  };
  const styles = (win.sbkCaptureStyles ??= { seen: new Set(), declared: new Set(), repeats: [] });
  styles.repeats ??= [];
  const inventory = () => {
    for (const sheet of doc.styleSheets) {
      if (styles.seen.has(sheet)) continue;
      const first = styles.seen.size === 0;
      styles.seen.add(sheet);
      const own = declarations(sheet);
      for (const { rule, keys } of own)
        if (!first && keys.some((k) => styles.declared.has(k)))
          styles.repeats.push({ rule, keys: keys.filter((k) => styles.declared.has(k)) });
      for (const { keys } of own) for (const k of keys) styles.declared.add(k);
    }
  };
  // The suspects that change a style in the preview or an open layer, as "selector { property:
  // fresh -> now }".
  const cascadeChanges = () => {
    inventory();
    const scopes = [preview(), ...doc.querySelectorAll(LAYERS)].filter(Boolean);
    const hits = [];
    for (const repeat of styles.repeats) {
      if (!ruleList(repeat.rule)) continue; // The sheet went away.
      const els = [];
      try {
        for (const scope of scopes) els.push(...scope.querySelectorAll(repeat.rule.selectorText));
      } catch {
        continue; // A selector querySelectorAll can't take (a pseudo-element) styles nothing here.
      }
      if (els.length > 0) hits.push({ repeat, els, props: [...repeat.rule.style] });
    }
    if (hits.length === 0) return [];
    const still = doc.createElement("style");
    still.textContent = "*,*::before,*::after{transition:none!important}";
    doc.head.append(still);
    const read = () =>
      hits.map(({ els, props }) =>
        els.map((el) => {
          const cs = win.getComputedStyle(el);
          return props.map((p) => cs.getPropertyValue(p));
        }),
      );
    const now = read();
    const taken = hits
      .map(({ repeat }) => {
        const list = ruleList(repeat.rule);
        return {
          repeat,
          list,
          index: [...list.cssRules].indexOf(repeat.rule),
          text: repeat.rule.cssText,
        };
      })
      .filter((t) => t.index >= 0);
    // Out last first so the indices hold, back in first first.
    for (const t of taken.toSorted((a, b) => b.index - a.index)) t.list.deleteRule(t.index);
    let fresh;
    try {
      fresh = read();
    } finally {
      for (const t of taken.toSorted((a, b) => a.index - b.index)) {
        t.list.insertRule(t.text, t.index);
        t.repeat.rule = t.list.cssRules[t.index];
      }
      still.remove();
    }
    const changes = [];
    hits.forEach(({ repeat, props }, h) =>
      now[h].forEach((values, e) =>
        values.forEach((value, p) => {
          if (value !== fresh[h][e][p])
            changes.push(
              `${repeat.rule.selectorText} { ${props[p]}: ${fresh[h][e][p]} -> ${value} }`,
            );
        }),
      ),
    );
    return [...new Set(changes)];
  };
  if (styles.seen.size === 0) {
    for (const sheet of doc.styleSheets) {
      styles.seen.add(sheet);
      for (const { keys } of declarations(sheet)) for (const k of keys) styles.declared.add(k);
    }
  }

  // Every occurrence of each placeholder, in any string in the payload.
  const swap = (payload) =>
    JSON.parse(
      Object.entries(substitute).reduce(
        (json, [from, to]) =>
          json.split(JSON.stringify(from).slice(1, -1)).join(JSON.stringify(to).slice(1, -1)),
        JSON.stringify(payload),
      ),
    );

  // Key order doesn't matter: the Builder re-serializes the payload into its URL.
  const canonical = (value) =>
    Array.isArray(value)
      ? value.map(canonical)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, canonical(value[key])]),
          )
        : value;
  const payloadKey = (payload) => JSON.stringify(canonical(payload));
  const sameJson = (a, b) => payloadKey(a) === payloadKey(b);
  const shown = () => {
    try {
      return JSON.parse(decodeURIComponent(win.location.hash.slice(1)));
    } catch {
      return undefined;
    }
  };

  // The Actions Preview's payload, as text. In the Builder (as measured, October 2026) it's a tab
  // next to Payload (role=tab, text "Actions Preview") that must be selected to show; its content
  // is one CodeMirror (`.p-bkb_codemirror .react-codemirror2 .CodeMirror`) holding only the latest
  // payload, "{}" before the first. Without a reader (`actions`), the last CodeMirror or <pre> on
  // the page whose text is "{}" or parses to an interaction payload (`block_actions`,
  // `view_submission`, `view_closed`) is read.
  const PAYLOAD_TYPES = /^(block_actions|view_submission|view_closed|block_suggestion)$/;
  const isPayload = (text) => {
    try {
      return PAYLOAD_TYPES.test(JSON.parse(text ?? "")?.type ?? "");
    } catch {
      return false;
    }
  };
  const actionsText = () => {
    if (readActionsText) return readActionsText() ?? undefined;
    const texts = [
      ...[...doc.querySelectorAll(".CodeMirror")].map((el) => el.CodeMirror?.getValue?.()),
      ...[...doc.querySelectorAll("pre")].map((el) => el.textContent),
    ];
    return texts.findLast((text) => text?.trim() === "{}" || isPayload(text));
  };
  /** The payload that appeared since `before` (the text read then), or null. */
  // Actions Preview keeps the last payload until the next one, and one can land a moment late: the
  // previous item's can still arrive after this item started. So each item settles on a baseline
  // first (the text stops changing), and a payload counts only when it differs from the text
  // before its step and from that baseline.
  let stale;
  const settleActions = async () => {
    let last = actionsText();
    for (let waited = 0; waited < 3000; waited += 500) {
      await sleep(500);
      const now = actionsText();
      if (now === last) break;
      last = now;
    }
    stale = last;
    return last;
  };
  const newAction = async (before) => {
    // Actions Preview updates a moment after the interaction.
    for (let waited = 0; waited <= 2000; waited += 250) {
      const now = actionsText();
      if (now !== undefined && now !== before && now !== stale && isPayload(now))
        return JSON.parse(now);
      await sleep(250);
    }
    return null;
  };
  // Selects one of the Builder's right-pane tabs (none in a stand-in), and gives the focus back.
  async function showTab(label) {
    const tab = [...doc.querySelectorAll('[role="tab"]')].find(
      (t) => t.textContent.trim() === label,
    );
    if (!tab || tab.getAttribute("aria-selected") === "true") return;
    // A scripted press has been missed once in a while; the tab is pressed again until it shows
    // selected, so a payload isn't written into the other tab's editor.
    for (let attempt = 0; attempt < 3 && tab.getAttribute("aria-selected") !== "true"; attempt++) {
      press(tab);
      await sleep(400);
    }
    if (doc.activeElement === tab) tab.blur();
  }

  // A button or link with a `url` opens a new tab in the Builder. Nothing the capture clicks may
  // navigate: window.open is a no-op during a run, and a click on a link in the preview or a layer
  // has its default prevented (its handlers still run, so Actions Preview still gets the payload).
  const open = win.open;
  win.open = (url) => {
    console.log("capture.js kept a new tab from opening:", url);
    return null;
  };
  const noNavigation = (event) => {
    const link = event.target?.closest?.("a[href]");
    if (link && (preview()?.contains(link) || link.closest(LAYERS))) event.preventDefault();
  };
  win.addEventListener("click", noNavigation, true);
  // Nor may anything open the operating system's file picker, which a real click on a file input
  // (or its label) or a script's input.click() / showPicker() would, and which leaves the run
  // waiting on a dialog outside the page. In the Builder a file input's button opens Slack's own
  // "Add file" dialog, which is left alone.
  const blockFilePicker = (event) => {
    const t = event.target;
    const input = t?.matches?.('input[type="file"]') ? t : t?.control;
    if (input?.type === "file") {
      event.preventDefault();
      console.log("capture.js kept the file picker from opening");
    }
  };
  win.addEventListener("click", blockFilePicker, true);
  const inputProto = win.HTMLInputElement.prototype;
  const { click: inputClick, showPicker: inputShowPicker } = inputProto;
  inputProto.click = function click() {
    if (this.type === "file") return console.log("capture.js kept the file picker from opening");
    return inputClick.call(this);
  };
  if (inputShowPicker)
    inputProto.showPicker = function showPicker() {
      if (this.type === "file") return console.log("capture.js kept the file picker from opening");
      return inputShowPicker.call(this);
    };

  // `holdActions` probes. The Builder shows its "waiting on the app" spinner (`p-action_block__icons`)
  // only while its blocks.actionsPreview request is in flight, about 130ms, too short to observe or
  // snapshot. A probe that sets it holds those requests from its first step until it has finished
  // (its snapshot included), then sends them, so the spinner stays up as it does for a slow app.
  const xhrProto = win.XMLHttpRequest.prototype;
  checks.set(payloadKey(shown()), {});
  // Keeps the server's answer to each payload (`checks`). Whatever isn't an answer (an error page, a
  // dropped request, a timeout, an abort) is a failed one: the Builder may say nothing about it.
  const { open: xhrOriginalOpen, send: xhrOriginalSend } = xhrProto;
  xhrProto.open = function open(method, url, ...rest) {
    this.sbkCheck = /\/blocks\.format(\?|$)/.test(String(url));
    return xhrOriginalOpen.call(this, method, url, ...rest);
  };
  xhrProto.send = function send(body) {
    if (this.sbkCheck) {
      let key;
      try {
        // A message is posted as `message`, a modal and App Home as `view`.
        key = payloadKey(JSON.parse(body.get("message") ?? body.get("view")));
      } catch {
        // Not the form the Builder sends today.
      }
      // A request that can't be tied to a payload counts as a failed one for the payload loaded last.
      const known = checks.has(key);
      const check = { asked: true };
      checks.set(known ? key : payloadKey(loaded.payload), check);
      const answered = () => {
        if (!known) {
          const error = "it was asked about a payload capture.js didn't load";
          check.answer = { ok: false, error };
          return;
        }
        const error = this.status ? `HTTP ${this.status}` : "no answer";
        try {
          check.answer = JSON.parse(this.responseText) ?? { ok: false, error };
        } catch {
          check.answer = { ok: false, error };
        }
      };
      this.addEventListener("loadend", answered, { once: true });
    }
    return xhrOriginalSend.call(this, body);
  };
  const { open: xhrOpen, send: xhrSend } = xhrProto;
  let releaseActions;
  const holdActions = () => {
    const queued = [];
    xhrProto.open = function open(method, url, ...rest) {
      this.sbkActions = String(url).includes("blocks.actionsPreview");
      return xhrOpen.call(this, method, url, ...rest);
    };
    xhrProto.send = function send(...args) {
      if (!this.sbkActions) return xhrSend.apply(this, args);
      queued.push(() => xhrSend.apply(this, args));
    };
    releaseActions = () => {
      xhrProto.open = xhrOpen;
      xhrProto.send = xhrSend;
      releaseActions = undefined;
      for (const send of queued) send();
    };
  };

  // `+full`: widens the preview by the most any horizontal scroll container hides, then expands
  // any container that still overflows (one with a width of its own) to its content, through one
  // temporary stylesheet so the page's style attributes aren't touched. Returns what it did and how
  // to undo it.
  const FULL = "data-sbk-full";
  const overflowing = (root) =>
    outermost(
      [...(root?.querySelectorAll("*") ?? [])].filter(
        (el) =>
          /^(auto|scroll)$/.test(win.getComputedStyle(el).overflowX) &&
          el.scrollWidth > el.clientWidth + 1,
      ),
    );
  const widen = async () => {
    const root = preview();
    const hidden = overflowing(root);
    const widenedBy = Math.max(0, ...hidden.map((el) => el.scrollWidth - el.clientWidth));
    const style = doc.createElement("style");
    const undo = () => {
      style.remove();
      for (const el of doc.querySelectorAll(`[${FULL}]`)) el.removeAttribute(FULL);
    };
    if (widenedBy === 0) return { info: { widenedBy: 0, expanded: 0 }, undo };
    const width = root.getBoundingClientRect().width + widenedBy;
    root.setAttribute(FULL, "root");
    style.textContent = `[${FULL}="root"]{width:${width}px!important;min-width:${width}px!important;max-width:none!important;flex:none!important}`;
    doc.head.append(style);
    await sleep(Math.min(300, settle || 1));
    let expanded = 0;
    for (const el of overflowing(root)) {
      el.setAttribute(FULL, String(++expanded));
      style.textContent += `[${FULL}="${expanded}"]{width:${el.scrollWidth}px!important;max-width:none!important;overflow-x:visible!important;flex:none!important}`;
    }
    await sleep(Math.min(300, settle || 1));
    return { info: { widenedBy, expanded }, undo };
  };

  const center = (el) => {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    const r = el.getBoundingClientRect();
    // A link that wraps has a box per line, and the middle of the box around them can lie on none.
    const inside = (line) =>
      line.left <= r.x + r.width / 2 &&
      line.right >= r.x + r.width / 2 &&
      line.top <= r.y + r.height / 2 &&
      line.bottom >= r.y + r.height / 2;
    const lines = [...el.getClientRects()];
    const at = lines.some(inside)
      ? r
      : lines.reduce((widest, line) => (line.width > widest.width ? line : widest), lines[0] ?? r);
    return {
      x: Math.round(at.x + at.width / 2),
      y: Math.round(at.y + at.height / 2),
      box: {
        x: Math.round(r.x),
        y: Math.round(r.y),
        width: Math.round(r.width),
        height: Math.round(r.height),
      },
    };
  };
  // Puts the preview and everything in it back to its start, and says whether anything moved. Slack
  // keeps a container's scroll position across a theme switch.
  const unscroll = () => {
    const root = preview();
    if (!root) return false;
    const moved = [root, ...root.querySelectorAll("*")].filter((e) => e.scrollLeft || e.scrollTop);
    for (const e of moved) e.scrollTo({ left: 0, top: 0, behavior: "instant" });
    return moved.length > 0;
  };
  // Where to click `el`, once a click there reaches it. A list scrolled to bring it into view can
  // ignore the pointer for a moment: Slack's (ReactVirtualized) turns off pointer events on its
  // rows for 150ms after a scroll, and a click then went to the list, not the option. The first
  // conversations pick after the Builder loads scrolls, since its list has the signed-in member
  // 10th, not first (catalog/section/multi-conversations-select@pick, 17 December 2026). An
  // overlay that keeps covering it still gets the click after `lookup` ms, as `pressed` allows.
  const clickable = async (el) => {
    const scrolls = [];
    for (let a = el.parentElement; a; a = a.parentElement)
      scrolls.push([a, a.scrollTop, a.scrollLeft]);
    let at = center(el);
    if (scrolls.every(([a, top, left]) => a.scrollTop === top && a.scrollLeft === left)) return at;
    const reaches = () => {
      const top = doc.elementFromPoint(at.x, at.y);
      return !!top && clickArea(el).some((c) => c.contains(top));
    };
    // The list hears of the scroll on the next frame.
    await sleep(50);
    for (const t0 = performance.now(); !reaches() && performance.now() - t0 < lookup;) {
      await sleep(25);
      at = center(el);
    }
    return at;
  };
  // Trusted input since the runner started listening: the browser marks real input `isTrusted`.
  // Pointer moves are many, so only the last one is kept. Each press keeps the path it took as it
  // was dispatched: a control can re-render its insides on a press (a feedback button swaps its
  // icon), which takes the target out of the control before a check looks.
  const trusted = [];
  let lastMove;
  const listen = (event) => {
    if (!event.isTrusted) return;
    if (event.type === "pointermove" || event.type === "pointerover")
      lastMove = { at: performance.now(), target: event.target };
    else
      trusted.push({
        type: event.type,
        key: event.key,
        target: event.target,
        path: event.composedPath(),
        x: event.clientX,
        y: event.clientY,
      });
  };
  const LISTENED = [
    "pointerdown",
    "mousedown",
    "mouseup",
    "click",
    "keydown",
    "wheel",
    "pointermove",
    "pointerover",
  ];
  // Passive, so listening to the wheel doesn't hold up the scroll it causes.
  for (const type of LISTENED) win.addEventListener(type, listen, { capture: true, passive: true });
  // A control and the wrappers that draw the same box: the pointer can rest on an overlay beside
  // the matched element (a time picker's value drawn over its input), so the control counts as
  // hovered when any of them is.
  const sameBox = (a, b) =>
    ["left", "top", "right", "bottom"].every((k) => Math.abs(a[k] - b[k]) <= 4);
  const hoverChain = (el) => {
    const box = el.getBoundingClientRect();
    const chain = [el];
    for (
      let a = el.parentElement;
      a && sameBox(a.getBoundingClientRect(), box);
      a = a.parentElement
    )
      chain.push(a);
    return chain;
  };
  // Whether a press counts as the click an instruction asked for on `el`: it went through the
  // control, a wrapper drawing its box, or the select or picker field around it (Slack draws a
  // time picker's value as an overlay beside its input, the chevron beside that, a date picker's
  // calendar button beside its input), or it landed inside the box the instruction gave, whatever
  // was on top there. That last is the click the driver made: an open menu's overlay that takes
  // it, so the control under it never sees it, is Slack's behaviour, and the probe records it.
  const FIELD_BOX = ".c-select_input__wrapper, .c-date_picker__select_container";
  const clickArea = (el) => [...hoverChain(el), el.closest?.(FIELD_BOX)].filter(Boolean);
  // A time picker's matched input sits under its value overlay (and the chevron beside it), so the
  // control counts as hovered, and the pointer as moved onto it, anywhere in the field.
  const hovers = (el) => clickArea(el).some((c) => c.matches(":hover"));
  // The mouse button is down on the control.
  const holdsPress = (el) => clickArea(el).some((c) => c.matches(":active"));
  const pressed = (since, el, box) => {
    const area = clickArea(el);
    return trusted
      .slice(since)
      .some(
        (e) =>
          (e.type === "click" || e.type === "mousedown") &&
          (e.path.some((n) => area.includes(n)) ||
            area.some((a) => a.contains(e.target)) ||
            (!!box &&
              e.x >= box.x - 1 &&
              e.x <= box.x + box.width + 1 &&
              e.y >= box.y - 1 &&
              e.y <= box.y + box.height + 1)),
      );
  };
  // Whether trusted key presses since `since` spelled `text` (in order, other keys between them
  // allowed). Typing into an open list can close it half way (Slack's static select picks the
  // highlighted option on a space), so the field's value can't be the only sign it was typed.
  const spelled = (since, text) => {
    let i = 0;
    for (const e of trusted.slice(since))
      if (e.type === "keydown" && i < text.length && e.key === text[i]) i += 1;
    return i === text.length;
  };
  // Hover by real input: the pointer has to move onto the control after `since`, so a pointer
  // that happens to rest there from an earlier item doesn't count.
  const movedOnto = (el, since) =>
    !!lastMove &&
    lastMove.at >= since &&
    clickArea(el).some((c) => c === lastMove.target || c.contains(lastMove.target));
  const ask = async (name, instruction, done) => {
    win.sbkCaptureReady = false;
    // A number per instruction, so a driver can wait for the next one (sbkAwaitInstruction).
    win.sbkCaptureSeq = (win.sbkCaptureSeq ?? 0) + 1;
    win.sbkCaptureWaiting = { seq: win.sbkCaptureSeq, name, ...instruction };
    console.log("sbkCaptureWaiting", JSON.stringify(win.sbkCaptureWaiting));
    await waitFor(name, done);
    win.sbkCaptureWaiting = undefined;
  };
  const focusable = (el) => (el.matches(FOCUSABLE) ? el : (el.querySelector(FOCUSABLE) ?? el));
  const focusVisible = (el) => {
    const active = doc.activeElement;
    return !!active && el.contains(active) && active.matches(":focus-visible");
  };

  // Holds real input on a control for a snapshot: the pointer on it, or keyboard focus.
  const hold = async (name, input, el, address) => {
    if (input === "hover") {
      const since = performance.now();
      await ask(
        name,
        { do: "hover", target: address, ...center(el) },
        () => hovers(el) && movedOnto(el, since),
      );
      return () => hovers(el);
    }
    // Keyboard focus: one real Tab (anywhere), then a scripted focus on the control, which then
    // matches :focus-visible. The pointer must be off it, or the snapshot shows hover and focus
    // together.
    if (hovers(el)) await ask(name, { do: "move-away", target: address }, () => !hovers(el));
    // A container that takes no focus itself (a card) would hand it to its first control (a
    // button of the card's): that's a capture of the button, not of the container.
    const kind = address.split("-")[0];
    const part = focusable(el);
    const other =
      part !== el &&
      allControls(preview()).find((c) => c.el === part && !c.address.startsWith(`${kind}-`));
    if (other)
      throw new Error(
        `${name}: ${address} can't take focus itself in the Builder; the focus would go to ${other.address}`,
      );
    part.focus({ preventScroll: true });
    // Block Kit Builder draws some controls as plain text (the message header's app name and
    // time are spans): no Tab makes them focused, so say so rather than ask for one.
    if (!el.contains(doc.activeElement))
      throw new Error(
        `${name}: ${address} can't take focus in the Builder (nothing in it is focusable)`,
      );
    // Always one fresh Tab, even when the scripted focus already matches :focus-visible: Slack
    // marks keyboard focus with its own class (`c-button--focus-visible`, a button's halo) only
    // after a key press it saw, and the scripted clicks before this item (theme, width, payload)
    // undo that. Not from the control itself: Slack's multi-select opens its list as it takes the
    // focus, and Tab then picks the first row. It also takes the focus back once the list is there,
    // so blur it until it stays blurred (catalog/input/multi-users-select@focus-field-1, 28 December
    // 2026). The browser still tabs on from where the focus was.
    for (let i = 0; el.contains(doc.activeElement); i++) {
      if (i === 20) throw new Error(`${name}: ${address} keeps taking the focus back`);
      doc.activeElement.blur();
      await sleep(100);
    }
    const since = trusted.length;
    await ask(name, { do: "key", key: "Tab", target: address }, () =>
      trusted.slice(since).some((e) => e.type === "keydown" && e.key === "Tab"),
    );
    await sleep(50);
    // The browser scrolls to what takes focus, as it does for a user's Tab: further than
    // scrollIntoView's "nearest" goes. The Tab above scrolled to the control after this one, so
    // start from an unscrolled preview. Focusing what already has focus scrolls nothing.
    unscroll();
    const taker = focusable(el);
    if (doc.activeElement === taker) taker.blur();
    taker.focus();
    if (!focusVisible(el))
      throw new Error(`${name}: ${address} took focus without :focus-visible after a Tab`);
    return () => focusVisible(el) && !hovers(el);
  };

  // A click leaves the pointer where it clicked, and what opened there (a confirm dialog's button)
  // or the Builder's block chrome then draws hovered, which the reference's name doesn't say. So
  // does a pointer an earlier item left. Before a snapshot that holds no hover, it moves off the
  // preview and off the controls of a dialog or list over it (their overlay covers the window, so
  // the pointer never leaves that).
  const LAYER_CONTROLS = [
    "button",
    "a",
    "input",
    "textarea",
    '[role^="option"]',
    '[role^="menuitem"]',
  ]
    .map((control) => `.ReactModal__Content ${control}:hover`)
    .join(", ");
  const pointed = () => !!preview()?.matches(":hover") || !!doc.querySelector(LAYER_CONTROLS);
  const pointerAway = async (name) => {
    if (!pointed()) return;
    await ask(name, { do: "move-away", target: "preview" }, () => !pointed());
    await sleep(Math.min(600, settle || 1));
  };

  // A probe step's target: a control address, or `{ role, name }` anywhere in the preview and its
  // open layers (an option in an open list).
  // A member or channel named by the placeholder import.ts gives it (redact.ts): "channel-one",
  // "User Two". import.ts numbers them by Slack ID, lowest first, the signed-in member ("(you)")
  // first, across every reference of the capture. So the option is found by ranking the IDs this
  // run has shown (the references recorded so far and the page now: an option label's or a chip's
  // data-qa) the same way, and taking the open list's option with the ID at that rank. A step can
  // name it without the workspace's own name.
  // As redact.ts ORDINALS.
  const ORDINALS = [
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
    "Twenty",
  ];
  const PLACEHOLDER = /^(?:channel-([a-z]+)|User ([A-Z][a-z]+))$/;
  const SLACK_IDS = { channel: /^C0/, member: /^(?:[UW]0|USLACK)/ };
  const QA_ID = /data-qa=\\?"((?:C0|U0|W0|USLACK)[A-Z0-9]+)\\?"/g;
  // As redact.ts sightings(): where an option or a picked token starts, and the name in it. A
  // name's ID is the last one between its row's start and the name, from no earlier name on, and
  // not one the payload itself uses (the fixture chose those). A mention or anything else on the
  // page is not numbered.
  const ROW_START = /\bclass=\\?"(?:c-select_options_list__option|c-token)[\s"\\]/g;
  const NAME = {
    member: /<[a-z]+\b[^>]*\bdata-qa=\\?"member_name\\?"[^>]*>([^<]+)</g,
    channel: /<[a-z]+\b[^>]*\bclass=\\?"c-channel_entity__name\b[^"\\]*\\?"[^>]*>([^<]+)</g,
  };
  const ID_TEXT = /\b(?:C0|U0|W0|USLACK)[A-Z0-9]+\b/g;
  const idsIn = (payload) => new Set(JSON.stringify(payload ?? null).match(ID_TEXT) ?? []);
  const META = /id=\\?"sbk-reference-meta\\?"[^>]*>([\s\S]*?)<\/script>/;
  const recordedIds = (html) => {
    try {
      return idsIn(JSON.parse(META.exec(html)?.[1] ?? "{}").payload);
    } catch {
      return new Set();
    }
  };
  const rowIds = (html, kind, own) => {
    const starts = [...html.matchAll(ROW_START)].map((m) => m.index);
    const ids = [];
    let previous = 0;
    for (const m of html.matchAll(NAME[kind])) {
      const row = starts.findLast((at) => at < m.index) ?? -1;
      const from = previous;
      previous = m.index + m[0].length;
      if (row < from || PLACEHOLDER.test(m[1].trim())) continue;
      const id = [...html.slice(row, m.index).matchAll(QA_ID)]
        .map((q) => q[1])
        .findLast((candidate) => SLACK_IDS[kind].test(candidate) && !own.has(candidate));
      if (id) ids.push(id);
    }
    return ids;
  };
  const selfIds = (win.sbkCaptureSelfIds ??= new Set());
  const idOf = (el, kind) =>
    [...el.querySelectorAll("[data-qa]")]
      .map((e) => e.getAttribute("data-qa"))
      .find((id) => SLACK_IDS[kind].test(id));
  const byPlaceholder = (name) => {
    const m = PLACEHOLDER.exec(name);
    if (!m) return undefined;
    const n = ORDINALS.indexOf(m[1] ? m[1][0].toUpperCase() + m[1].slice(1) : m[2]);
    const kind = m[1] ? "channel" : "member";
    const options = inLayers('[role="option"]')
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => ({ el, id: idOf(el, kind) }))
      .filter((o) => o.id);
    for (const o of options) if (/\(you\)/.test(o.el.textContent ?? "")) selfIds.add(o.id);
    const recorded = Object.values(win.sbkCaptureOutput?.references ?? {});
    const seen = new Set([
      ...recorded.flatMap((html) => rowIds(html, kind, recordedIds(html))),
      ...rowIds(doc.body.innerHTML, kind, shownIds),
    ]);
    const ranked = [...seen].toSorted(
      (a, b) => Number(selfIds.has(b)) - Number(selfIds.has(a)) || (a < b ? -1 : 1),
    );
    return n < 0 ? undefined : options.find((o) => o.id === ranked[n])?.el;
  };
  // A calendar day named relative to the day the step runs ("today+1"), as Slack's day buttons
  // name it: "Monday, December 14th, 2026". A run that crosses midnight still picks the right day.
  const RELATIVE_DAY = /^today([+-]\d+)?$/;
  const dayName = (spec) => {
    const m = RELATIVE_DAY.exec(spec);
    if (!m) return spec;
    const date = new Date();
    date.setDate(date.getDate() + Number(m[1] ?? 0));
    const day = date.getDate();
    const suffix =
      day % 100 >= 11 && day % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][day % 10] ?? "th");
    const month = date.toLocaleString("en-US", { month: "long" });
    const weekday = date.toLocaleString("en-US", { weekday: "long" });
    return `${weekday}, ${month} ${day}${suffix}, ${date.getFullYear()}`;
  };
  const resolveStep = (spec) => {
    if (typeof spec === "string") {
      const t = target(spec);
      if (!t) return undefined;
      const inPreview = controls(preview(), t.kind);
      // A section accessory's multi-select shows its chips only in its selection dialog.
      const all = t.kind === "chip" && !inPreview.length ? controls(doc, t.kind) : inPreview;
      return all[t.index - 1];
    }
    if (spec.role === "option" && PLACEHOLDER.test(spec.name)) return byPlaceholder(spec.name);
    const name = spec.role === "button" ? dayName(spec.name) : spec.name;
    const scopes = [preview(), ...doc.querySelectorAll(LAYERS)].filter(Boolean);
    const text = (el) =>
      (el.getAttribute("aria-label") || el.getAttribute("alt") || el.textContent || "")
        .replace(/\s+/g, " ")
        .trim();
    return scopes
      .flatMap((scope) => [...scope.querySelectorAll(roleSelector(spec.role))])
      .find((el) => el.getClientRects().length > 0 && text(el) === name);
  };
  // A control can render a moment after the preview settles (a contact card waits for its member):
  // a lookup gives it `lookup` ms to appear before the step fails.
  const found = async (find) => {
    const t0 = performance.now();
    for (;;) {
      const el = find();
      if (el || performance.now() - t0 >= lookup) return el;
      await sleep(Math.min(250, lookup));
    }
  };
  // A role written down, or the one an element has by its tag (probes.ts IMPLICIT_ROLES).
  const IMPLICIT_ROLES = {
    link: "a[href]",
    button: "button",
    checkbox: 'input[type="checkbox"]',
    radio: 'input[type="radio"]',
    textbox: 'textarea, input:not([type]), input[type="text"]',
    img: "img[alt]",
  };
  const roleSelector = (role) =>
    [`[role="${role}"]`, IMPLICIT_ROLES[role]].filter(Boolean).join(", ");
  const describe = (spec) => (typeof spec === "string" ? spec : `${spec.role} "${spec.name}"`);
  const typeInto = (el, text) => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
    setter?.call(el, `${el.value ?? ""}${text}`);
    el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text }));
  };
  const keyOf = (combo) => {
    const parts = combo.split("+");
    // Playwright's name for the space bar; the DOM's key is " ".
    const key = parts.at(-1) === "Space" ? " " : parts.at(-1);
    return { key, shiftKey: parts.includes("Shift"), altKey: parts.includes("Alt") };
  };
  // A key goes to the page once the preview and its open layers stop changing: Slack redraws a
  // multi-select's list for a moment after a pick, and an Escape pressed then left the list open
  // in 4 captures of 4; waiting first, 10 of 10 closed (catalog/input/multi-users-select@pick and
  // two more @pick fixtures, Block Kit Builder, 14 December 2026).
  const QUIET_MS = 300;
  const quiet = async () => {
    const now = () =>
      [preview(), ...doc.querySelectorAll(LAYERS)].map((el) => el?.innerHTML ?? "").join("\n");
    let html = now();
    let since = performance.now();
    for (const t0 = since; performance.now() - since < Math.min(QUIET_MS, settle || 1);) {
      if (performance.now() - t0 >= lookup) return;
      await sleep(50);
      const next = now();
      if (next !== html) [html, since] = [next, performance.now()];
    }
  };
  const runStep = async (name, step, i, count) => {
    const where = { name, step: i + 1, of: count };
    if (step.wait !== undefined) return sleep(step.wait);
    // A block that scrolls itself, scrolled by script: a scroll needs no trusted input.
    if (step.scroll !== undefined) {
      const el = await found(() => resolveStep(step.scroll));
      if (!el) throw new Error(`${name}: step ${i + 1} finds no ${describe(step.scroll)}`);
      const to = (value, max) => (value === "end" ? max : value);
      el.scrollTo({
        left: to(step.left ?? el.scrollLeft, el.scrollWidth),
        top: to(step.top ?? el.scrollTop, el.scrollHeight),
        behavior: "instant",
      });
      return;
    }
    if (step.wheel !== undefined) {
      if (!real) throw new Error(`${name}: step ${i + 1} turns the wheel, which needs real input`);
      const since = trusted.length;
      return ask(name, { ...where, do: "wheel", by: step.wheel }, () =>
        trusted.slice(since).some((e) => e.type === "wheel"),
      );
    }
    if (step.leave) {
      if (!real)
        throw new Error(`${name}: step ${i + 1} moves the pointer, which needs real input`);
      const since = performance.now();
      return ask(
        name,
        { ...where, do: "move-away", target: "preview" },
        () => lastMove?.at >= since && !pointed(),
      );
    }
    if (step.key !== undefined) {
      const { key, ...modifiers } = keyOf(step.key);
      await quiet();
      const since = trusted.length;
      if (!real) {
        const at = doc.activeElement ?? doc.body;
        for (const type of ["keydown", "keyup"])
          at.dispatchEvent(
            new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...modifiers }),
          );
        return;
      }
      return ask(name, { ...where, do: "key", key: step.key }, () =>
        trusted.slice(since).some((e) => e.type === "keydown" && e.key === key),
      );
    }
    if (step.type !== undefined) {
      const field = doc.activeElement;
      const before = field?.value ?? field?.textContent ?? "";
      if (!real && field) return typeInto(field, step.type);
      const since = trusted.length;
      return ask(
        name,
        { ...where, do: "type", text: step.type },
        () =>
          `${doc.activeElement?.value ?? doc.activeElement?.textContent ?? ""}` ===
            `${before}${step.type}` ||
          spelled(since, step.type) ||
          win.sbkCaptureReady,
      );
    }
    const spec = step.click ?? step.hover ?? step.press;
    const el = await found(() => resolveStep(spec));
    if (!el) throw new Error(`${name}: step ${i + 1} finds no ${describe(spec)}`);
    const t = typeof spec === "string" ? target(spec) : undefined;
    if (step.click !== undefined && t?.kind === "button" && urlButtons[t.index - 1] && !allowUrls)
      throw new Error(
        `${name}: step ${i + 1} clicks ${spec}, a button with a url, which opens a tab; pass ` +
          "allowUrls: true to click it with window.open held off (only where capture.js runs in " +
          "the page's own world)",
      );
    if (step.hover !== undefined) {
      const since = performance.now();
      await ask(
        name,
        { ...where, do: "hover", target: describe(spec), ...center(el) },
        () => hovers(el) && movedOnto(el, since),
      );
      return el;
    }
    if (step.press !== undefined) {
      if (!real) throw new Error(`${name}: step ${i + 1} holds a press, which needs real input`);
      const at = await clickable(el);
      await ask(name, { ...where, do: "press", target: describe(spec), ...at }, () =>
        holdsPress(el),
      );
      return el;
    }
    if (!real) return press(el);
    const since = trusted.length;
    const at = await clickable(el);
    // A mousedown counts as well as a click: a list option can unmount on mousedown, before the
    // click reaches it.
    await ask(name, { ...where, do: "click", target: describe(spec), ...at }, () =>
      pressed(since, el, at.box),
    );
  };

  // What loops (a running task's sparkle, a button's spinner) would be frozen wherever the snapshot
  // happens to find it. It's held a quarter through its cycle instead, so two captures get the same
  // values; there a pulse is halfway between its two colors, where the package's own rests. What
  // ends is left alone: `settle` has waited for it.
  const holdLoops = () => {
    const loops = doc
      .getAnimations()
      // One whose cycle takes no time has ended already, and has no quarter to hold it at.
      .filter((a) => a.effect?.getTiming().duration > 0)
      // One that follows the scroll position has no time to hold it at, and stands still by itself.
      .filter((a) => a.timeline === doc.timeline && a.effect?.getTiming().iterations === Infinity)
      .map((a) => ({ a, time: a.currentTime, rate: a.playbackRate }));
    for (const { a } of loops) {
      const { delay, duration } = a.effect.getTiming();
      let time = delay + duration / 4;
      // Below zero it hasn't started. Two cycles on, one that alternates runs the same way.
      while (time < 0) time += duration * 2;
      // Not with pause(): once a script has called pause() or play() on a CSS animation, the page's
      // own animation-play-state no longer reaches it.
      a.playbackRate = 0;
      a.currentTime = time;
    }
    return () => {
      for (const { a, time, rate } of loops) {
        a.playbackRate = rate;
        a.currentTime = time;
      }
    };
  };

  // A tall payload gives the Builder's preview pane a vertical scrollbar, which takes 8px off the
  // message (504px, not 512). References show it at its full width, as a shorter payload is, so the
  // scrollbar is hidden from the start of an item until the run ends. Hidden only for the snapshot, it
  // moved the controls at the right after Slack had placed a tooltip or a menu against them
  // (extra/home/container-media@focus-menu-1, 25 December 2026). The pane still scrolls. A pane is
  // marked before it overflows too: steps can make the preview taller.
  let scrollbarStyle;
  const hideScrollbars = async () => {
    let wider = false;
    for (let a = preview()?.parentElement; a && a !== doc.body; a = a.parentElement) {
      if (a.hasAttribute("data-sbk-noscrollbar")) continue;
      if (!/^(auto|scroll)$/.test(win.getComputedStyle(a).overflowY)) continue;
      a.setAttribute("data-sbk-noscrollbar", "");
      wider ||= a.scrollHeight > a.clientHeight + 1;
    }
    if (!scrollbarStyle) {
      scrollbarStyle = doc.createElement("style");
      scrollbarStyle.textContent =
        "[data-sbk-noscrollbar]{scrollbar-width:none!important}" +
        "[data-sbk-noscrollbar]::-webkit-scrollbar{display:none!important;width:0!important}";
      doc.head.append(scrollbarStyle);
    }
    // Let the Builder's own layout code see the wider pane.
    if (wider) await sleep(Math.min(300, settle || 1));
  };
  const showScrollbars = () => {
    scrollbarStyle?.remove();
    for (const a of doc.querySelectorAll("[data-sbk-noscrollbar]"))
      a.removeAttribute("data-sbk-noscrollbar");
  };

  // Freezes the preview as the reference `refName`: waits for transitions, checks the cascade
  // hasn't been reordered and the held input still holds, widens it for `+full`, snapshots.
  const freezeAs = async (refName, { want, held, holds = () => true }) => {
    // Let transitions (80–160ms in Slack) finish before freezing the computed styles.
    await sleep(settle);
    // Transitions advance only with rendered frames. A Chrome window covered by another one keeps
    // `visibilityState` "visible" and its focus, but renders about one frame in 500ms, and an open
    // select's focus ring (an 80ms transition) then stays at its transparent start (Block Kit
    // Builder, 16 October 2026). The page can also lose focus after the item started. Wait for
    // both before freezing, then for the transitions again.
    if (!adapter) {
      let waited = false;
      for (const t0 = performance.now(); !(doc.hasFocus() && (await rendering())); waited = true) {
        if (performance.now() - t0 > timeout)
          throw new Error(`${refName}: timed out waiting for the Builder window to render`);
        win.sbkCaptureWaiting =
          `${refName}: bring the Builder's window to the front, uncovered, and focus it ` +
          "without clicking the preview";
        if (!waited) console.log(win.sbkCaptureWaiting);
        await sleep(250);
      }
      if (waited) {
        win.sbkCaptureWaiting = undefined;
        await sleep(settle);
      }
    }
    const reordered = (when) => {
      const changes = cascadeChanges();
      if (changes.length > 0)
        throw new Error(
          `${refName}: ${when} the Builder loaded a stylesheet that repeats rules it already had, ` +
            `which changes ${changes.length} styles in the preview (${changes.slice(0, 3).join("; ")}); ` +
            "reload the Builder, paste snapshot.js and capture.js again, and resume",
        );
    };
    // The Builder may have replaced the pane since the item started; the new one has its scrollbar.
    await hideScrollbars();
    reordered("before the snapshot,");
    if (!holds()) throw new Error(`${refName}: the ${held.input} didn't hold until the snapshot`);
    const full = want.full ? await widen() : undefined;
    let release;
    let html;
    try {
      release = holdLoops();
      html = await snap(win, {
        targets: allControls(preview()),
        // State facts are read at rest, at the preview's own width; a held state would be the
        // base they're measured from.
        stateStyles: stateStyles && !want.interaction && !want.full,
        ...(held && { input: held }),
        ...(full && { full: full.info }),
      });
    } finally {
      release?.();
      full?.undo();
    }
    html = html.replace(/ data-sbk-full="[^"]*"/g, "");
    // The Builder loads all three with the page, whatever the preview shows.
    const missing = [400, 700, 900].filter(
      (weight) =>
        !html.includes(`font-family: Slack-Lato; font-weight: ${weight}; font-style: normal`),
    );
    if (!adapter && missing.length > 0)
      throw new Error(
        `${refName}: the snapshot misses Slack-Lato in weight ${missing.join(", ")}; reload the ` +
          "Builder and resume",
      );
    // A sheet that arrived while the snapshot was taken (a chart's, as it rendered wider).
    reordered("while it snapshotted,");
    if (!holds())
      throw new Error(
        `${refName}: the ${held.input} was lost during the snapshot; hold it again and resume`,
      );
    if (!adapter && !doc.hasFocus())
      throw new Error(`${refName}: the Builder page lost focus during the snapshot; resume`);
    if (!adapter) {
      const meta = JSON.parse(/id="sbk-reference-meta">(\{.*?\})</.exec(html)?.[1] ?? "{}");
      if (typeof meta.width === "number" && !want.interaction && !want.full)
        checkWidth(refName, meta.width, want.mobile);
    }
    references[refName] = html;
    record("references", refName, html);
  };

  // Closes what an interaction opened, so the next item starts closed.
  const dismissAll = async () => {
    // Slack's confirm dialog ignores Escape; close it from its own Cancel (or Close) button.
    const dismiss = inLayers("button").find((b) =>
      /^(Cancel|Close)$/.test(b.textContent.trim() || b.getAttribute("aria-label") || ""),
    );
    if (dismiss) press(dismiss);
    doc.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    doc.activeElement?.dispatchEvent?.(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await sleep(Math.min(300, settle || 1));
  };

  /**
   * Closes a list or menu an earlier item left open. At rest it would be in the snapshot, as in some
   * fidelity multi-selects; before a click it would make that click close it
   * (catalog/input/multi-static-select@pick+mobile, 28 December 2026). `dismissAll` had closed it, but
   * Slack's multi-select opens its list again as the next payload draws the field, so this looks once
   * that has loaded. A list a scripted Escape doesn't close is closed with a real key.
   */
  const closeLeftOpen = async (name) => {
    const leftOpen = () =>
      doc.querySelector('.ReactModalPortal [role="listbox"], .ReactModalPortal [role="menu"]');
    if (!leftOpen()) return;
    await dismissAll();
    if (!leftOpen()) return;
    const since = trusted.length;
    await ask(name, { do: "key", key: "Escape" }, () =>
      trusted.slice(since).some((e) => e.type === "keydown" && e.key === "Escape"),
    );
    await sleep(Math.min(300, settle || 1));
    if (leftOpen())
      throw new Error(
        `${name}: a list an earlier item opened is still open; reload the Builder and resume`,
      );
  };

  // What this call captured, and everything since the page loaded or `sbkCaptureReset()`, for a
  // runner that calls this once per item and copies the output at the end. Starting over is a
  // call of its own, so a runner can't drop what it captured by passing an option every time.
  // Block Kit Builder keeps an element's state across payloads (keyed by block and action id): a
  // multi-select's chosen "Red" stayed in every later payload with the same ids, even one whose
  // options don't have it. So before a payload with interactive elements the preview is first
  // given a neutral payload of the same surface, which unmounts every element, and after loading,
  // what the preview shows is checked against what the payload sets: chips, input values, checked
  // boxes. A difference is retried once through the neutral payload, then the run stops.
  // No fixture may have one of these: the preview couldn't change from it to the fixture's.
  const NEUTRAL = {
    message: { blocks: [{ type: "divider" }, { type: "divider" }] },
    modal: {
      type: "modal",
      title: { type: "plain_text", text: "Reset" },
      blocks: [{ type: "divider" }],
    },
    home: { type: "home", blocks: [{ type: "divider" }] },
    attachment: { attachments: [{ blocks: [{ type: "divider" }, { type: "divider" }] }] },
  };
  const elementsOf = (value, out = [], key) => {
    if (Array.isArray(value)) for (const v of value) elementsOf(v, out, key);
    else if (value && typeof value === "object") {
      if (typeof value.type === "string" && typeof value.action_id === "string")
        out.push(key === "accessory" ? { ...value, accessory: true } : value);
      for (const [k, v] of Object.entries(value))
        if (v && typeof v === "object") elementsOf(v, out, k);
    }
    return out;
  };
  // Blocks the Builder keeps state for without an element: a plan or task card expanded, a
  // container collapsed, a table sorted or paged, a carousel or chart scrolled, an image or video
  // hidden. plan@mobile was captured expanded after plan@expanded, from the same payload, and
  // area-multi-series@mobile 60px scrolled after @hover-menu-1+mobile had scrolled its menu button
  // into view.
  const STATEFUL_BLOCKS =
    /^(plan|task_card|container|data_table|data_visualization|carousel|image|video)$/;
  // Only blocks count, the payload's and a container's child blocks: an image element (a
  // section's accessory, a context's) has no state, where an image block's title toggle does.
  const blocksOf = (payload) => (Array.isArray(payload) ? payload : (payload?.blocks ?? []));
  const keepsState = (payload) =>
    blocksOf(payload).some(
      (block) => STATEFUL_BLOCKS.test(block?.type ?? "") || keepsState(block?.child_blocks ?? []),
    );
  const TEXT_INPUTS = /^(plain_text_input|number_input|email_text_input|url_text_input)$/;
  const INITIAL = ["initial_options", "initial_users", "initial_conversations", "initial_channels"];
  /** What the preview shows that its payload doesn't set, as "chips: 1, expected 0". */
  const foreignState = (payload) => {
    const els = elementsOf(payload);
    const root = preview();
    if (!root) return [];
    const out = [];
    // A section accessory's multi-select is a button that counts its choices; it shows no chips.
    const chips = els
      .filter((e) => e.type.startsWith("multi_") && !e.accessory)
      .reduce((n, e) => n + INITIAL.reduce((m, f) => m + (e[f]?.length ?? 0), 0), 0);
    const shownChips = root.querySelectorAll(".c-token").length;
    if (shownChips !== chips) out.push(`chips: ${shownChips}, expected ${chips}`);
    const values = els
      .filter((e) => TEXT_INPUTS.test(e.type))
      .map((e) => `${e.initial_value ?? ""}`);
    const shownValues = controls(root, "input").map((el) => el.value ?? "");
    if (shownValues.length === values.length)
      shownValues.forEach((v, i) => {
        if (v !== values[i]) out.push(`input-${i + 1}: "${v}", expected "${values[i]}"`);
      });
    const checked = els
      .filter((e) => e.type === "checkboxes")
      .reduce((n, e) => n + (e.initial_options?.length ?? 0), 0);
    const shownChecked = controls(root, "checkbox").filter((el) => el.checked).length;
    if (shownChecked !== checked) out.push(`checked boxes: ${shownChecked}, expected ${checked}`);
    const radios = els.filter((e) => e.type === "radio_buttons" && e.initial_option).length;
    const shownRadios = controls(root, "radio").filter((el) => el.checked).length;
    if (shownRadios !== radios) out.push(`checked radios: ${shownRadios}, expected ${radios}`);
    return out;
  };

  // Which of the payload's buttons, in document order (as `button-<n>` counts them), have a url.
  const buttonsWithUrls = (value, out = []) => {
    if (Array.isArray(value)) for (const v of value) buttonsWithUrls(v, out);
    else if (value && typeof value === "object") {
      if (value.type === "button" || value.type === "workflow_button") out.push(!!value.url);
      for (const v of Object.values(value)) if (v && typeof v === "object") buttonsWithUrls(v, out);
    }
    return out;
  };
  let urlButtons = [];
  // The Slack IDs the payload on show uses: the fixture's own, never numbered.
  let shownIds = new Set();

  const references = {};
  if (reset) refuse("capture.js no longer takes reset: true; call window.sbkCaptureReset() first");
  const recorded = win.sbkCaptureOutput;
  let failed = false;
  try {
    let previous = "";
    let previousPayload;
    for (const item of items) {
      const { name, payload, probe } = item;
      const want = parse(name);
      urlButtons = buttonsWithUrls(payload);
      shownIds = idsIn(swap(payload));
      // Without focus the Builder draws an open select without its focus ring, and a modal can be
      // frozen mid fade-in: started from DevTools in its own window, the page has neither. Wait for a
      // click into the page.
      if (!adapter && !doc.hasFocus()) {
        win.sbkCaptureWaiting = `${name}: click into the Builder page so it has focus`;
        console.log(win.sbkCaptureWaiting);
        await waitFor(name, () => doc.hasFocus());
        win.sbkCaptureWaiting = undefined;
      }
      if (!adapter && payload.blocks && payload.attachments?.length > 0)
        throw new Error(
          `${name}: the Builder leaves out the attachments of a message with blocks; give the attachment a fixture without them`,
        );
      if (!adapter && surfaceOf(payload) === "attachment" && payload.attachments.length > 1)
        throw new Error(
          `${name}: the Builder previews only the first attachment; give each a fixture of its own`,
        );
      if (builder.theme() !== want.theme) await builder.setTheme(want.theme);
      const size = want.mobile ? "mobile" : "desktop";
      // The Builder disables its preview-size menu for App Home and modals, which it previews only at
      // desktop width; a mobile name for one would capture the desktop preview.
      const desktopOnly = { home: "App Home", modal: "modals" }[payload?.type];
      if (want.mobile && desktopOnly)
        throw new Error(`${name}: the Builder previews ${desktopOnly} only at desktop width`);
      // Load first: it switches the surface, and App Home and modals disable the size menu, so a
      // mobile message right after a modal couldn't set its width the other way round.
      // An attachment after another one can keep its bar: one in "good", which the Builder draws no bar
      // for, was once captured with the green one of an earlier item (25 December 2026).
      const stateful =
        elementsOf(payload).length > 0 ||
        keepsState(payload) ||
        surfaceOf(payload) === "attachment";
      // The neutral preview, which the item's own has to replace: the Builder updates its URL before
      // its preview and can take seconds longer, and an unchanged divider would pass for settled.
      let cleared;
      const neutral = async () => {
        const empty = NEUTRAL[surfaceOf(payload)];
        // A Builder just opened or reloaded can show the neutral payload already: no change to wait
        // for.
        const before =
          !adapter && sameJson(shown(), empty) ? undefined : (preview()?.innerHTML ?? "");
        await load(name, empty);
        if (!adapter) await settled(before);
        cleared = preview()?.innerHTML;
      };
      // A payload with interactive elements starts from a clean preview, also the first after a
      // load: the Builder's own sample payload uses the same action ids as its catalog's.
      // So does a run's first when the page already holds it (a reload keeps it in the URL): the
      // Builder doesn't have the text it already has checked again, so nothing would tell whether its
      // preview is stale.
      const heldBefore =
        !adapter && previousPayload === undefined && sameJson(shown(), swap(payload));
      if (stateful || heldBefore) await neutral();
      await load(name, swap(payload));
      if (builder.previewSize() !== size) await builder.setPreviewSize(size);
      if (builder.previewSize() !== size)
        throw new Error(`${name}: the Builder's preview is ${builder.previewSize()}, not ${size}`);
      // The same payload again (another theme or width of it) can render the same HTML, so don't wait
      // for it to differ from the last capture.
      const same = JSON.stringify(payload) === previousPayload;
      if (!adapter) await settled(cleared ?? (same ? undefined : previous));
      // Switching from a modal back to a message, the Builder has kept showing the modal: the
      // capture then froze the previous item under this name. Check the Builder's own record of
      // what it shows (its URL) against the payload, reload once if it differs, then give up.
      if (!adapter && !sameJson(shown(), swap(payload))) {
        await load(name, swap(payload));
        await settled(cleared ?? previous);
        if (!sameJson(shown(), swap(payload)))
          throw new Error(`${name}: the Builder kept showing the previous payload`);
      }
      previousPayload = JSON.stringify(payload);
      if (stateful && foreignState(payload).length > 0) {
        await neutral();
        await load(name, swap(payload));
        if (!adapter) await settled(cleared);
        const foreign = foreignState(payload);
        if (foreign.length > 0)
          throw new Error(
            `${name}: the Builder kept state from an earlier item (${foreign.join("; ")}); ` +
              "reload the Builder (what was captured is kept), paste the scripts again and resume",
          );
      }

      // Slack highlights a code block with Shiki, which gives up on a line after 20ms: the first
      // render after the Builder loads a grammar ends slow lines early, each as one token, and can
      // mark a later brace invalid (catalog/markdown/code, 14 December 2026). Every later render
      // is complete, so render the payload again and capture that one.
      if (preview()?.querySelector("pre.shiki")) {
        await neutral();
        await load(name, swap(payload));
        if (!adapter) await settled(cleared);
      }

      // The Builder keeps an image hidden across payloads, the neutral one included: after
      // callout@hidden+mobile hid it, callout@hidden+mobile+dark's own click showed it again. No
      // payload hides an image, so one that loads hidden is an earlier item's; show it.
      const hiddenImages = () => [
        ...(preview()?.querySelectorAll(
          '.c-expandable_trigger[aria-label="image"][aria-expanded="false"], button[aria-label="Image preview"][data-qa-expandable-trigger-key][aria-expanded="false"]',
        ) ?? []),
      ];
      if (hiddenImages().length > 0) {
        for (const toggle of hiddenImages()) press(toggle);
        if (!adapter) await settled(undefined);
        if (hiddenImages().length > 0)
          throw new Error(`${name}: an image an earlier item hid stays hidden`);
      }

      // A hover on a citation of a message has Slack look the message up, and the page then draws the
      // citation gray with a trash can in every preview, a neutral one between them or not, until it
      // reloads: rich-text-citation/known-types@hover-link-3 showed it on link 2 after @hover-link-2
      // (28 December 2026). A fresh page never draws it before a hover.
      if (preview()?.querySelector('svg[data-qa="trash"][aria-label="Deleted message"]'))
        throw new Error(
          `${name}: the preview still marks a message as deleted that an earlier item's hover ` +
            "looked up; reload the Builder and resume",
        );

      await closeLeftOpen(name);
      await hideScrollbars();
      // Without its scrollbar, and before an interaction or `@full` changes the width, which the
      // snapshot's own check skips.
      if (!adapter)
        checkWidth(name, Math.round(preview().getBoundingClientRect().width), want.mobile);
      // The same payload in another theme keeps what an earlier item scrolled.
      if (unscroll()) await sleep(Math.min(600, settle || 1));

      const input = /^(hover|focus)-(.*)$/.exec(want.interaction ?? "");
      const actionKey = name.replace(/\+(mobile|full|dark)/g, "");
      // Only probes, submits and fixture-specific interactions send a payload; the others don't
      // switch to Actions Preview (selecting a tab takes the focus a held state needs).
      const sends =
        (!!probe && !item.snapshotOnly && want.theme !== "dark" && !want.mobile) ||
        want.interaction === "submit-errors" ||
        (!!want.interaction &&
          !input &&
          !OPENERS[want.interaction] &&
          want.interaction !== "scrolled-end");
      if (sends) await showTab("Actions Preview");
      const actionsBefore = sends ? await settleActions() : undefined;
      let holds = () => true;
      let held;
      let byHand = false;
      if (probe) {
        if (!observe) throw new Error(`${name}: pass observe (observe.js) to record a probe`);
        // A probe run in another theme or width, or with `snapshotOnly`, only takes its
        // snapshots: its behaviour and payloads were recorded in light, at desktop width.
        const snapshotOnly = item.snapshotOnly || want.theme === "dark" || want.mobile;
        const steps = probe.steps ?? [];
        if (probe.holdActions) holdActions();
        // Before the first observation, or it holds the hover (a tooltip) an earlier item ended on
        // (catalog/container/with-image@menu-hide, 2 January 2027). The hovers of the steps stay.
        await pointerAway(name);
        const observations = [observe(win, { side: "slack" })];
        const modifiers = name.split("@")[1].split("+").slice(1);
        let hovered;
        // Whether the pointer rests where a hover step put it: a wait or a key after it leaves it
        // there, as compare.ts does on ours (states.ts).
        let resting = false;
        for (const [i, step] of steps.entries()) {
          const before = actionsText();
          if (step.snapshot !== undefined) {
            // A reference mid-probe, named after the step, with the item's theme and width; a
            // hover just before it is held through it.
            const el = hovered;
            const pressing = steps[i - 1]?.press;
            if (!resting) await pointerAway(name);
            await freezeAs([`${want.fixture}@${step.snapshot}`, ...modifiers].join("+"), {
              want: { ...want, interaction: step.snapshot },
              ...(el && {
                held:
                  pressing !== undefined
                    ? { input: "press", target: describe(pressing) }
                    : { input: "hover", target: describe(steps[i - 1].hover) },
                holds: () => (pressing !== undefined ? holdsPress(el) : hovers(el)),
              }),
            });
            // Released off the control, so nothing is clicked.
            if (pressing !== undefined) {
              const since = trusted.length;
              await ask(name, { do: "release", target: describe(pressing) }, () =>
                trusted.slice(since).some((e) => e.type === "mouseup"),
              );
              hovered = undefined;
              resting = false;
            }
          } else {
            hovered = await runStep(name, step, i, steps.length);
            if (step.hover !== undefined || step.press !== undefined) resting = true;
            else if (step.click !== undefined || step.scroll !== undefined || step.leave)
              resting = false;
          }
          await sleep(Math.min(400, settle || 1));
          // A held request leaves Actions Preview as it was: nothing to wait for.
          const action = snapshotOnly || releaseActions ? null : await newAction(before);
          observations.push({ ...observe(win, { side: "slack" }), action });
        }
        if (!snapshotOnly)
          record("behaviour", actionKey, {
            ...(probe.holdActions && { holdActions: true }),
            steps,
            observations,
          });
        // A probe that ends on a hover holds it through its snapshot.
        if (probe.snapshot && hovered) {
          const el = hovered;
          held = { input: "hover", target: describe(steps.at(-1).hover) };
          holds = () => hovers(el);
        } else if (probe.snapshot && !resting) await pointerAway(name);
      } else if (input) {
        const t = target(input[2]);
        const el = await found(() => controls(preview(), t.kind)[t.index - 1]);
        if (!el) throw new Error(`${name}: the preview has no ${input[2]}`);
        // A held hover shows no focus: the Builder can leave the control an earlier item picked in
        // focused, and its ring then shows in the hover capture (catalog/actions/all-selects).
        if (input[1] === "hover" && preview()?.contains(doc.activeElement)) {
          doc.activeElement.blur();
          await sleep(Math.min(600, settle || 1));
        }
        holds = await hold(name, input[1], el, input[2]);
        held = { input: input[1], target: input[2] };
      } else if (want.interaction === "submit-errors") {
        const el = controls(preview(), "submit")[0];
        if (!el) throw new Error(`${name}: the preview has no modal submit button`);
        const html = preview().innerHTML;
        if (real) {
          const since = trusted.length;
          const at = center(el);
          await ask(name, { do: "click", target: "submit-1", ...at }, () =>
            pressed(since, el, at.box),
          );
        } else press(el);
        await sleep(Math.min(600, settle || 1));
        const action = await newAction(actionsBefore);
        record("behaviour", actionKey, {
          steps: [{ click: "submit-1" }],
          observations: observe ? [{ ...observe(win, { side: "slack" }), action }] : [{ action }],
          changed: preview()?.innerHTML !== html,
        });
        held = { input: "submit", target: "submit-1" };
      } else if (want.interaction === "scrolled-end") {
        // The first horizontal scroll container that overflows, scrolled fully right.
        const [scroller] = overflowing(preview());
        if (!scroller) throw new Error(`${name}: nothing in the preview scrolls sideways`);
        scroller.scrollTo({ left: scroller.scrollWidth, behavior: "instant" });
        await sleep(Math.min(600, settle || 1));
      } else if (want.interaction && OPENERS[want.interaction] && !item.steps) {
        const opener = preview()?.querySelector(OPENERS[want.interaction]);
        // A typed-into select opens on a real click. A scripted press neither focuses it (no focus
        // ring) nor empties a chosen option to the placeholder, as a click does (Block Kit Builder,
        // 16 October 2026). A date field too: on a scripted press Slack's calendar takes the focus
        // onto its opening day and washes it blue, which a click or a key never does (6 December
        // 2026). A stand-in page (`adapter`) keeps the scripted press.
        if (!adapter && opener?.matches("input.c-select_input, .c-date_picker_input")) {
          const { x, y, box } = center(opener);
          await ask(name, { do: "click", target: "field-1", x, y, box }, () =>
            opened(want.interaction),
          );
          // The pointer is left on the field; the reference shows the open list without hover.
          if (hovers(opener))
            await ask(name, { do: "move-away", target: "field-1" }, () => !hovers(opener));
        } else if (opener) press(opener);
        await sleep(Math.min(600, settle || 1));
        // A multi-select showing chips didn't open on a click or ArrowDown in the Builder. Ask for
        // a click past the chips, at the field's empty end, then a typed letter; give up quickly.
        const field = opener && controls(preview(), "field").find((f) => f.contains(opener));
        if (!opened(want.interaction) && field?.querySelector(".c-token")) {
          const { box, y } = center(field);
          const since = performance.now();
          await ask(
            name,
            {
              do: "click",
              target: "field-1",
              x: box.x + box.width - 12,
              y,
              box,
              fallback: "if the list doesn't open, type one letter",
            },
            () => opened(want.interaction) || performance.now() - since > chipTimeout,
          );
          if (!opened(want.interaction))
            throw new Error(
              `${name}: the multi-select shows chips and the Builder doesn't open its list (not on ` +
                "a scripted press, a click past the chips or a typed letter); capture its @open " +
                "from a payload without initial options",
            );
        }
        if (!opened(want.interaction)) {
          win.sbkCaptureReady = false;
          win.sbkCaptureSeq = (win.sbkCaptureSeq ?? 0) + 1;
          win.sbkCaptureSeq = (win.sbkCaptureSeq ?? 0) + 1;
          win.sbkCaptureWaiting = name;
          await waitFor(name, () => opened(want.interaction) || win.sbkCaptureReady);
        }
      } else if (want.interaction && item.steps) {
        // A fixture-specific interaction written down as steps (interactions.ts): performed with
        // real input, as a probe's are, instead of by a person, also where the interaction is one
        // scripted above (an @confirm on the second button). A hover last is held through the
        // snapshot.
        let hovered;
        for (const [i, step] of item.steps.entries()) {
          hovered = await runStep(name, step, i, item.steps.length);
          await sleep(Math.min(400, settle || 1));
        }
        // Steps standing in for a scripted @open, @confirm or @dialog must open what the name
        // says, or the reference would show the message without it and only compare would notice.
        if (OPENERS[want.interaction] && !(await found(() => opened(want.interaction))))
          throw new Error(
            `${name}: its steps don't open the ${want.interaction === "open" ? "list" : "dialog"} ` +
              `its @${want.interaction} name says`,
          );
        const last = item.steps.at(-1);
        if (hovered && last && "hover" in last) {
          const el = hovered;
          held = { input: "hover", target: describe(last.hover) };
          holds = () => hovers(el);
        }
      } else if (want.interaction) {
        win.sbkCaptureReady = false;
        win.sbkCaptureSeq = (win.sbkCaptureSeq ?? 0) + 1;
        win.sbkCaptureWaiting = name;
        await waitFor(name, () => win.sbkCaptureReady);
        // Performed by a person, who may be holding a hover the name means.
        byHand = true;
      }
      win.sbkCaptureWaiting = undefined;
      // A rest capture shows no focus: the Builder can leave a control focused when a payload
      // loads (a static select's focus ring was once captured as its rest state).
      if (!probe && !input && !want.interaction && preview()?.contains(doc.activeElement)) {
        doc.activeElement.blur();
        await sleep(Math.min(600, settle || 1));
      }
      // Nor the keyboard focus an earlier item marked: Slack keeps its `--focus-visible` class (a
      // link's or a button's focus ring) on the control after the focus leaves, also across
      // payloads, until the page reloads (rich-text-date/mixed@mobile and timepicker@mobile were
      // captured so after their @focus items). A hover capture holds no focus either.
      const focusMarked = () => preview()?.querySelector('[class*="--focus-visible"]');
      if (!probe && (!want.interaction || input?.[1] === "hover") && focusMarked()) {
        const marker = [...focusMarked().classList].find((c) => c.endsWith("--focus-visible"));
        throw new Error(
          `${name}: the preview still marks an earlier item's keyboard focus (${marker}); ` +
            "reload the Builder and resume",
        );
      }
      if (!probe && held?.input !== "hover" && !byHand) await pointerAway(name);
      if (sends && !probe && want.interaction !== "submit-errors") {
        const action = await newAction(actionsBefore);
        if (action) record("actions", actionKey, action);
      }
      if (probe && !probe.snapshot) {
        releaseActions?.();
        await dismissAll();
        await flush();
        continue;
      }
      await freezeAs(name, { want, held, holds });
      releaseActions?.();
      previous = preview()?.innerHTML ?? "";

      if (want.interaction) await dismissAll();
      if (input?.[1] === "focus") doc.activeElement?.blur?.();
      await flush();
    }
  } catch (error) {
    failed = true;
    win.sbkCaptureError = String(error);
    throw error;
  } finally {
    // What a failed item recorded before it failed (a mid-probe reference) is kept too.
    releaseActions?.();
    showScrollbars();
    await flush();
    win.sbkCaptureRunning = false;
    win.open = open;
    xhrProto.open = xhrOriginalOpen;
    xhrProto.send = xhrOriginalSend;
    win.removeEventListener("click", noNavigation, true);
    win.removeEventListener("click", blockFilePicker, true);
    inputProto.click = inputClick;
    if (inputShowPicker) inputProto.showPicker = inputShowPicker;
    for (const type of LISTENED) win.removeEventListener(type, listen, true);
    win.sbkCaptureWaiting = undefined;
    const count =
      Object.keys(references).length +
      Object.keys(recorded.actions).length +
      Object.keys(recorded.behaviour).length;
    if (download && count > 0) {
      const a = doc.createElement("a");
      a.href = URL.createObjectURL(new Blob([win.sbkCaptureJson()], { type: "application/json" }));
      a.download = `block-kit-refs-${download}${failed ? "-partial" : ""}.json`;
      doc.body.append(a);
      a.click();
      a.remove();
    }
  }
  return references;
};
