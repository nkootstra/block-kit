// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// capture.js drives Block Kit Builder through a capture list. Here a stand-in page plays the
// Builder (its adapter records what the runner asked for), so the loop itself is what's tested.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { readPayloads } from "./lock";

const CAPTURE = await Bun.file(join(import.meta.dir, "capture.js")).text();

// The runner waits for the preview to settle; a hang should fail one case, not the whole file.
setDefaultTimeout(30_000);

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(() => browser.close());

/** A stand-in Builder: a preview with a select that opens a portalled list when clicked. */
const BUILDER = `<!doctype html><html class="sk-client-theme--light"><body>
  <div class="p-bkb_preview__message" style="width:512px"><div class="c-select_input" tabindex="0">Pick one</div><button class="c-button">Delete</button></div>
  <script>
    window.log = [];
    document.querySelector(".c-select_input").addEventListener("click", () => {
      const portal = document.createElement("div");
      portal.className = "ReactModalPortal";
      portal.innerHTML = '<div class="ReactModal__Overlay c-popover"><div class="ReactModal__Content"><div class="c-select_options_list__wrapper" style="height:108px;background:#fff">Option</div></div></div>';
      document.body.append(portal);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") document.querySelectorAll(".ReactModalPortal").forEach((p) => p.remove());
    });
    window.adapter = {
      load: async (payload) => { window.log.push("load " + JSON.stringify(payload)); },
      theme: () => document.documentElement.classList.contains("sk-client-theme--dark") ? "dark" : "light",
      setTheme: async (t) => { window.log.push("theme " + t); document.documentElement.className = "sk-client-theme--" + t; },
      previewSize: () => window.size || "desktop",
      setPreviewSize: async (s) => { window.log.push("size " + s); window.size = s; },
    };
    window.snap = async () => {
      const open = document.querySelector(".ReactModalPortal") ? "open" : "closed";
      window.log.push("snap " + open + " " + window.adapter.theme() + " " + window.adapter.previewSize());
      return "<html>" + open + "</html>";
    };
  </script>
</body></html>`;

async function run(
  items: { name: string; payload: unknown }[],
  substitute?: Record<string, string>,
) {
  page = await browser.newPage();
  await page.setContent(BUILDER);
  await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
  return page.evaluate(
    async ([list, map]) => {
      const w = window as unknown as {
        capture: (o: unknown) => Promise<Record<string, string>>;
        adapter: unknown;
        snap: unknown;
        log: string[];
      };
      const results = await w.capture({
        items: list,
        snap: w.snap,
        adapter: w.adapter,
        settle: 0,
        substitute: map,
      });
      return { results, log: w.log };
    },
    [items, substitute] as const,
  );
}

/**
 * A stand-in for the real Builder's controls, as measured in it (October 2026), so the runner's own
 * adapter is exercised: the surface and preview-size menus are comboboxes that open on ArrowDown
 * (a scripted click doesn't open them) with `[role=option]` items; changing the surface can raise
 * an "Are you sure?" alertdialog; the theme toggle's label names the theme it switches to; the
 * editor is a CodeMirror whose value the preview renders.
 */
const REAL_BUILDER = `<!doctype html><html><body>
  <button aria-label="Switch to dark mode" id="theme"></button>
  <div role="combobox" tabindex="0" data-qa="bkb-surface-select-button">Message Preview</div>
  <div role="combobox" tabindex="0" data-qa="bkb-preview-select-button">Desktop</div>
  <div class="CodeMirror"></div>
  <input type="range" aria-label="Resize preview and code editor" aria-valuenow="50">
  <div id="card" style="box-sizing:border-box;padding:0 20px;max-width:700px;width:552px"><div id="stage"><div class="p-bkb_preview__message" style="width:512px"></div></div></div>
  <script>
    window.log = [];
    // Like the Builder's, as measured on 25 December 2026 in a 1440px window: the divider is a hidden
    // slider that follows the arrow keys in steps of 2% and End to 70% for the preview, whose card is
    // at most 700px wide. \`window.pane\` is the width both panes share.
    const slider = document.querySelector("input[type=range]");
    const split = (percent) => {
      slider.setAttribute("aria-valuenow", percent);
      const widest = parseFloat(getComputedStyle(document.getElementById("card")).maxWidth) || Infinity;
      const card = Math.min(widest, Math.round(((window.pane ?? 1212) * percent) / 100) - 54);
      document.getElementById("card").style.width = card + "px";
      const p = document.querySelector("#stage > .p-bkb_preview__message");
      if (p && !window.mobile) p.style.width = card - 40 + "px";
    };
    slider.addEventListener("keydown", (e) => {
      if (window.stuck === e.key) return;
      const now = Number(slider.getAttribute("aria-valuenow"));
      split({ ArrowRight: Math.min(70, now + 2), ArrowLeft: Math.max(30, now - 2), End: 70 }[e.key] ?? now);
    });
    const cm = document.querySelector(".CodeMirror");
    cm.CodeMirror = {
      value: "",
      setValue(v) {
        this.value = v;
        const payload = JSON.parse(v);
        const surface = { modal: "Modal Preview", home: "App Home Preview" }[payload.type] ?? (payload.attachments && !payload.blocks ? "Attachment Preview" : "Message Preview");
        if (document.querySelector('[data-qa="bkb-surface-select-button"]').textContent !== surface) return;
        const render = () => {
          const cls = { modal: "p-bkb_preview_modal", home: "p-bkb_app_home" }[payload.type] ?? "p-bkb_preview__message";
          const mobile = window.mobile && cls === "p-bkb_preview__message";
          document.getElementById("stage").innerHTML =
            '<div class="' + cls + '" style="width:' + (mobile ? 400 : cls === "p-bkb_preview_modal" ? 520 : parseInt(document.getElementById("card").style.width) - 40) + 'px">' + v + "</div>";
          // Like Slack, a contact card shows a placeholder for its member while it looks them up,
          // here for longer than the runner's settle time, then shows what it found.
          // Like the Builder, an image's hidden state outlives the payload: its toggle keeps
          // whatever an earlier item left (\`window.imageHidden\`).
          if (/"type": *"image"/.test(v)) {
            const toggle = document.createElement("button");
            toggle.className = "c-expandable_trigger";
            toggle.setAttribute("aria-label", "image");
            const show = () => toggle.setAttribute("aria-expanded", String(!window.imageHidden));
            show();
            toggle.addEventListener("click", () => {
              window.imageHidden = !window.imageHidden;
              window.log.push(window.imageHidden ? "image hidden" : "image shown");
              show();
            });
            document.querySelector("#stage > div").append(toggle);
          }
          // Like Slack's Shiki, which stops a slow line after 20ms, the first code block the page
          // highlights is cut short; every later render of it is complete.
          if (v.includes('"rich_text_preformatted"')) {
            const pre = document.createElement("pre");
            pre.className = "shiki";
            pre.textContent = window.shikiWarm ? "warm" : "cold";
            window.log.push("code " + pre.textContent);
            window.shikiWarm = true;
            document.querySelector("#stage > div").append(pre);
          }
          if (v.includes('"contact_card"')) {
            const card = document.createElement("div");
            card.setAttribute("data-qa", "bk_contact_card_block");
            card.innerHTML = '<span data-qa="member_name__missing" class="c-missing_text"></span>';
            document.querySelector("#stage > div").append(card);
            setTimeout(() => {
              card.textContent = "This content could not be displayed.";
              window.log.push("contact card resolved");
            }, 400);
          }
          // A mentioned member has a loading bar until Slack knows them, or knows that they don't exist.
          if (/"user_id"|"initial_user"/.test(v) && !v.includes('"contact_card"')) {
            const member = document.createElement("span");
            member.className = "c-missing_text c-missing_text--unknown";
            document.querySelector("#stage > div").append(member);
            setTimeout(() => {
              member.className = "c-missing_text c-missing_text--non-existent";
              window.log.push("member resolved");
            }, 400);
          }
        };
        setTimeout(() => {
          // The Builder keeps the payload it was given in its URL, which it updates before the
          // preview: a payload with an element can take it much longer (\`window.previewLag\`).
          location.hash = encodeURIComponent(JSON.stringify(payload));
          if (window.previewLag && v.includes('"action_id"')) setTimeout(render, window.previewLag);
          else render();
        }, 50);
      },
    };
    // \`window.strict\`: the Builder has its server check each payload (blocks.format), as measured
    // on 23 December 2026. The URL takes the payload first; then the alert of an earlier payload goes
    // and the preview on show is marked as loading; the answer replaces the preview, or puts the old
    // one back, drawn again with other markup, under an alert with what is wrong. When the server
    // itself fails, the Builder asks twice more and puts the old preview back without a word; that it
    // does the same when no answer can be read is assumed. The text it already has isn't checked again.
    const lax = cm.CodeMirror.setValue;
    cm.CodeMirror.setValue = function (v) {
      if (!window.strict) return lax.call(this, v);
      if (v === this.value) return;
      this.value = v;
      const payload = JSON.parse(v);
      const preview = document.querySelector("#stage > div");
      const list = () => preview.querySelector(".p-sui-bkb_previews-blocks");
      clearTimeout(window.debounce);
      const ask = (left) => {
        const request = new XMLHttpRequest();
        request.open("POST", "https://slack.test/api/blocks.format?_x_id=1");
        if (v.includes("times out")) request.timeout = 100;
        if (v.includes("is aborted")) setTimeout(() => request.abort(), 50);
        request.addEventListener("loadend", () => {
          let answer = { ok: false };
          try {
            answer = JSON.parse(request.responseText);
          } catch {}
          const again = answer.error === "internal_error" && left > 0;
          if (!again || window.unmarks)
            for (const b of list().children) b.classList.remove("p-bkb_preview__block--is_loading");
          if (again && window.unmarks) list().setAttribute("aria-label", "tried " + left);
          if (again) return setTimeout(ask, 150, left - 1);
          if (answer.ok && payload.type === "modal") {
            preview.className = "p-bkb_preview_modal";
            preview.style.width = "520px";
          }
          if (answer.ok)
            list().innerHTML = (payload.blocks ?? payload.attachments[0].blocks)
              .filter((b) => b.type !== "ghost")
              .map((b) => '<div class="p-bkb_preview__block"><div data-qa="bkb_block_name">' + JSON.stringify(b) + "</div>" + (b.type === "alert" ? '<div class="c-alert c-alert--level_error">Heads up</div>' : "") + "</div>")
              .join("");
          else for (const b of list().children) b.setAttribute("aria-label", "kept " + ++window.kept);
          if (!answer.errors) return;
          const alert = document.createElement("div");
          alert.className = "c-alert c-alert--boxed c-alert--level_error";
          alert.innerHTML = "There’s an issue with your JSON: " + answer.errors[0].message + ". (<a>line 7</a>)";
          document.getElementById("stage").before(alert);
        });
        const body = new FormData();
        body.append("token", "none");
        body.append(window.field ?? (payload.type ? "view" : "message"), window.extra ? JSON.stringify({ ...payload, extra: 1 }) : v);
        window.asked = (window.asked ?? 0) + 1;
        request.send(body);
      };
      window.debounce = setTimeout(() => {
        location.hash = encodeURIComponent(v);
        setTimeout(() => {
          document.querySelector(".c-alert--boxed.c-alert--level_error")?.remove();
          for (const b of list().children) b.classList.add("p-bkb_preview__block--is_loading");
          ask(2);
        }, 40);
      }, 50);
    };
    window.kept = 0;
    const theme = document.getElementById("theme");
    theme.addEventListener("click", () => {
      const toDark = theme.getAttribute("aria-label") === "Switch to dark mode";
      theme.setAttribute("aria-label", toDark ? "Switch to light mode" : "Switch to dark mode");
      window.log.push("theme " + (toDark ? "dark" : "light"));
    });
    function menu(qa, labels, onPick) {
      const box = document.querySelector('[data-qa="' + qa + '"]');
      box.addEventListener("click", () => window.log.push("ignored click " + qa));
      box.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowDown" || box.getAttribute("aria-disabled") === "true") return;
        const list = document.createElement("div");
        list.setAttribute("role", "listbox");
        labels.forEach((label) => {
          const o = document.createElement("div");
          o.setAttribute("role", "option");
          o.textContent = label;
          o.addEventListener("click", () => { list.remove(); onPick(label, box); });
          list.append(o);
        });
        document.body.append(list);
      });
    }
    menu("bkb-preview-select-button", ["Desktop", "Mobile"], (label, box) => {
      box.textContent = label;
      window.mobile = label === "Mobile";
      window.log.push("size " + label);
      // The preview re-renders at the new width.
      if (cm.CodeMirror.value) cm.CodeMirror.setValue(cm.CodeMirror.value);
    });
    menu("bkb-surface-select-button", ["Message Preview", "Attachment Preview", "Modal Preview", "App Home Preview"], (label, box) => {
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "alertdialog");
      dialog.innerHTML = "Are you sure? <button>Cancel</button> <button>I'm Sure</button>";
      dialog.querySelectorAll("button")[1].addEventListener("click", () => {
        dialog.remove();
        box.textContent = label;
        // Like the Builder, App Home and modals preview at desktop width only: the size menu shows
        // "Desktop" and is disabled.
        const size = document.querySelector('[data-qa="bkb-preview-select-button"]');
        const desktopOnly = !/^(Message|Attachment) Preview$/.test(label);
        size.setAttribute("aria-disabled", String(desktopOnly));
        size.textContent = desktopOnly ? "Desktop" : window.mobile ? "Mobile" : "Desktop";
        window.log.push("surface " + label);
      });
      document.body.append(dialog);
    });
    window.snap = async () => {
      const p = document.querySelector(".p-bkb_preview__message, .p-bkb_preview_modal, .p-bkb_app_home");
      const code = p.querySelector("pre.shiki");
      if (code) window.log.push("snap shows " + code.textContent);
      window.log.push("snap " + p.className + " " + p.style.width);
      return "<html>" + "<style>" + (window.weights ?? [400, 700, 900]).map((w) => "@font-face { font-family: Slack-Lato; font-weight: " + w + "; font-style: normal; }").join("") + "</style>" + p.innerHTML + "</html>";
    };
  </script>
</body></html>`;

/** The answers of Slack's blocks.format, as measured: what is wrong, or that the server failed. */
const formatAnswer = (payload: string, asked: number) => {
  if (payload.includes("fails once") && asked === 1) return { ok: false, error: "internal_error" };
  if (payload.includes("workflow_button"))
    return { ok: false, error: "invalid_blocks", errors: [{ message: "Invalid trigger url" }] };
  if (payload.includes('"remote"')) return { ok: false, error: "internal_error" };
  return { ok: true };
};

async function runReal(
  items: { name: string; payload: unknown }[],
  setup?: string | (() => unknown),
  settle = 100,
  stage?: () => unknown,
) {
  page = await browser.newPage();
  const asked = new Map<string, number>();
  await page.route("https://slack.test/**", async (route) => {
    const payload = /name="(?:message|view|other)"\r\n\r\n([\s\S]*?)\r\n--/.exec(
      route.request().postData() ?? "",
    )![1]!;
    asked.set(payload, (asked.get(payload) ?? 0) + 1);
    const headers = { "access-control-allow-origin": "*" };
    if (/slow|times out|is aborted/.test(payload)) await Bun.sleep(600);
    if (payload.includes("is dropped")) return route.abort();
    if (payload.includes("gets a 502"))
      return route.fulfill({ status: 502, headers, body: "<html>Bad gateway</html>" });
    if (payload.includes("gets a page")) return route.fulfill({ headers, body: "<html></html>" });
    // The page may have given up on the request (its timeout, its abort).
    await route
      .fulfill({ headers, json: formatAnswer(payload, asked.get(payload)!) })
      .catch(() => {});
  });
  await page.setContent(REAL_BUILDER);
  if (stage) await page.evaluate(stage);
  if (setup) await page.evaluate(setup);
  await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
  return page.evaluate(
    async ([list, settle]) => {
      const w = window as unknown as {
        capture: (o: unknown) => Promise<Record<string, string>>;
        snap: unknown;
        log: string[];
      };
      try {
        const results = await w.capture({
          items: list,
          snap: w.snap,
          settle,
          patience: 1500,
          viewport: false,
        });
        return { results, error: undefined, log: w.log.filter((l) => !l.startsWith("ignored")) };
      } catch (e) {
        return {
          results: {} as Record<string, string>,
          error: String(e),
          log: w.log.filter((l) => !l.startsWith("ignored")),
        };
      }
    },
    [items, settle] as const,
  );
}

/** A stand-in whose confirm dialog, like Slack's, ignores Escape and closes from its buttons. */
const CONFIRM_BUILDER = `<!doctype html><html class="sk-client-theme--light"><body>
  <div class="p-bkb_preview__message" style="width:512px"><button class="c-button">Delete</button></div>
  <script>
    window.log = [];
    document.querySelector(".c-button").addEventListener("click", () => {
      const portal = document.createElement("div");
      portal.className = "ReactModalPortal";
      portal.innerHTML = '<div class="ReactModal__Overlay c-dialog"><div role="dialog" class="ReactModal__Content c-dialog__content">Are you sure? <button>Cancel</button><button>Delete</button></div></div>';
      portal.querySelector("button").addEventListener("click", () => portal.remove());
      document.body.append(portal);
    });
    window.adapter = {
      load: async () => {},
      theme: () => "light",
      setTheme: async () => {},
      previewSize: () => "desktop",
      setPreviewSize: async () => {},
    };
    window.snap = async () => {
      window.log.push("snap " + (document.querySelector(".ReactModalPortal") ? "dialog" : "closed"));
      return "<html></html>";
    };
  </script>
</body></html>`;

describe("capture.js with Slack's confirm dialog", () => {
  it("closes a confirm dialog that ignores Escape before the next capture", async () => {
    page = await browser.newPage();
    await page.setContent(CONFIRM_BUILDER);
    await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
    const log = await page.evaluate(async () => {
      const w = window as unknown as {
        capture: (o: unknown) => Promise<unknown>;
        adapter: unknown;
        snap: unknown;
        log: string[];
      };
      await w.capture({
        items: [
          { name: "extra/actions/more-elements@confirm", payload: {} },
          { name: "extra/actions/more-elements", payload: {} },
        ],
        snap: w.snap,
        adapter: w.adapter,
        settle: 0,
      });
      return w.log;
    });
    expect(log).toEqual(["snap dialog", "snap closed"]);
  });
});

describe("capture.js against the real Builder's controls", () => {
  // `catalog/callout/callout` was captured twice with its contact card still looking up its
  // member: the preview had stopped changing for longer than the settle time by then.
  // `catalog/callout/callout@hidden+mobile+dark` showed its image: the Builder still had it hidden
  // from `@hidden+mobile`, so the item's own click showed it again.
  it("shows an image an earlier item left hidden before capturing", async () => {
    const { error, log } = await runReal(
      [
        {
          name: "catalog/image/title",
          payload: { blocks: [{ type: "image", image_url: "x.png", alt_text: "x" }] },
        },
      ],
      () => ((window as unknown as { imageHidden: boolean }).imageHidden = true),
    );
    expect(error).toBeUndefined();
    expect(log).toEqual(["image shown", "snap p-bkb_preview__message 512px"]);
  });

  it("leaves an image that loads shown alone", async () => {
    const { error, log } = await runReal([
      {
        name: "catalog/image/title",
        payload: { blocks: [{ type: "image", image_url: "x.png", alt_text: "x" }] },
      },
    ]);
    expect(error).toBeUndefined();
    expect(log).toEqual(["snap p-bkb_preview__message 512px"]);
  });

  it("captures a code block as every render after the first highlights it", async () => {
    const { error, log } = await runReal([
      {
        name: "catalog/rich-text/preformatted",
        payload: {
          blocks: [
            {
              type: "rich_text",
              elements: [{ type: "rich_text_preformatted", language: "javascript", elements: [] }],
            },
          ],
        },
      },
    ]);
    expect(error).toBeUndefined();
    expect(log.filter((l) => l.startsWith("snap") || l.startsWith("code"))).toEqual([
      "code cold",
      "code warm",
      "snap shows warm",
      "snap p-bkb_preview__message 512px",
    ]);
  });

  it("waits for a contact card to finish looking up its member", async () => {
    const { error, log } = await runReal([
      {
        name: "catalog/contact-card/default",
        payload: { blocks: [{ type: "contact_card", user_id: "U0123456789" }] },
      },
    ]);
    expect(error).toBeUndefined();
    expect(log).toEqual(["contact card resolved", "snap p-bkb_preview__message 512px"]);
  });

  it("waits for a member to be looked up, in a mention and in a select", async () => {
    const { error, log } = await runReal([
      {
        name: "catalog/rich-text/user",
        payload: {
          blocks: [
            {
              type: "rich_text",
              elements: [
                {
                  type: "rich_text_section",
                  elements: [{ type: "user", user_id: "U0123456789" }],
                },
              ],
            },
          ],
        },
      },
      {
        name: "catalog/actions/users",
        payload: {
          blocks: [
            {
              type: "actions",
              elements: [{ type: "users_select", initial_user: "U0123456789" }],
            },
          ],
        },
      },
    ]);
    expect(error).toBeUndefined();
    expect(log).toEqual([
      "member resolved",
      "snap p-bkb_preview__message 512px",
      "member resolved",
      "snap p-bkb_preview__message 512px",
    ]);
  });

  it("switches theme, preview size and surface through the Builder's own menus", async () => {
    const { log } = await runReal([
      {
        name: "catalog/section/plain-text@mobile+dark",
        payload: { blocks: [{ type: "divider" }] },
      },
      {
        name: "extra/modal/alert",
        payload: { type: "modal", title: { type: "plain_text", text: "Hi" }, blocks: [] },
      },
    ]);
    expect(log).toEqual([
      "theme dark",
      "size Mobile",
      "snap p-bkb_preview__message 400px",
      "theme light",
      "surface Modal Preview",
      "snap p-bkb_preview_modal 520px",
    ]);
  });

  it("captures an attachment in the Builder's own preview for one", async () => {
    const attachments = [{ color: "#2eb886", blocks: [{ type: "divider" }] }];
    const { error, log } = await runReal([
      { name: "extra/fidelity/message-attachments/default@mobile", payload: { attachments } },
      { name: "catalog/section/plain-text", payload: { blocks: [{ type: "divider" }] } },
    ]);
    expect(error).toBeUndefined();
    expect(log.filter((l) => /^(surface|snap)/.test(l))).toEqual([
      "surface Attachment Preview",
      "snap p-bkb_preview__message 400px",
      "surface Message Preview",
      "snap p-bkb_preview__message 512px",
    ]);
  });

  it("captures an attachment at the preview's full width, and a message after it at 512px", async () => {
    const attachments = [{ blocks: [{ type: "divider" }] }];
    const { error, log } = await runReal([
      { name: "extra/a/attachment", payload: { attachments } },
      { name: "extra/section/a", payload: { blocks: [{ type: "divider" }] } },
      { name: "extra/a/attachment@mobile", payload: { attachments } },
    ]);
    expect(error).toBeUndefined();
    expect(log.filter((l) => l.startsWith("snap"))).toEqual([
      "snap p-bkb_preview__message 660px",
      "snap p-bkb_preview__message 512px",
      "snap p-bkb_preview__message 400px",
    ]);
  });

  it("captures a fixture in extra/wide at the preview's full width, and the one after it at 512px", async () => {
    const blocks = [{ type: "divider" }];
    const { error, log } = await runReal([
      { name: "extra/wide/section", payload: { blocks } },
      { name: "extra/section/a", payload: { blocks } },
      { name: "extra/wide/home", payload: { type: "home", blocks } },
      { name: "extra/home/a", payload: { type: "home", blocks } },
      { name: "extra/wide/section@mobile", payload: { blocks } },
      { name: "extra/wide/modal", payload: { type: "modal", blocks } },
    ]);
    expect(error).toBeUndefined();
    expect(log.filter((l) => l.startsWith("snap"))).toEqual([
      "snap p-bkb_preview__message 660px",
      "snap p-bkb_preview__message 512px",
      "snap p-bkb_app_home 660px",
      "snap p-bkb_app_home 512px",
      "snap p-bkb_preview__message 400px",
      "snap p-bkb_preview_modal 520px",
    ]);
  });

  it("refuses an attachment when the window is too narrow for the preview's full width", async () => {
    const attachments = [{ blocks: [{ type: "divider" }] }];
    const { error, log } = await runReal(
      [{ name: "extra/a/attachment", payload: { attachments } }],
      () => {
        (window as unknown as { pane: number }).pane = 1000;
      },
    );
    expect(error).toMatch(
      /extra\/a\/attachment: the Builder's preview is 606px wide, not 660px\. .*make the window wider/,
    );
    expect(log.some((l) => l.startsWith("snap"))).toBe(false);
  });

  const ATTACHMENT = { attachments: [{ blocks: [{ type: "divider" }] }] };
  const MESSAGE = { blocks: [{ type: "divider" }] };

  it.each(["640px", "none"])(
    "refuses an attachment when Slack gives the preview's card a widest size of %s",
    async (maxWidth) => {
      const { error, log } = await runReal(
        [{ name: "extra/a/attachment", payload: ATTACHMENT }],
        `document.getElementById("card").style.maxWidth = "${maxWidth}";`,
      );
      expect(error).toMatch(
        /extra\/a\/attachment: the Builder's preview is \d+px wide, not 660px\. .*Slack changed the card/,
      );
      expect(log.some((l) => l.startsWith("snap"))).toBe(false);
    },
  );

  it("refuses an attachment when the divider doesn't move, or is gone", async () => {
    const item = { name: "extra/a/attachment", payload: ATTACHMENT };
    const stuck = await runReal([item], `window.stuck = "End";`);
    expect(stuck.error).toMatch(/the divider between the Builder's panes stays at 50%/);
    const gone = await runReal(
      [item],
      `document.querySelector("input[type=range]").setAttribute("aria-label", "Split");`,
    );
    expect(gone.error).toMatch(/the Builder has no divider between its panes/);
  });

  it.each(["extra/section/a", "extra/section/a@full", "extra/section/a@open"])(
    "refuses %s when the divider doesn't go back after an attachment",
    async (name) => {
      const { error, log } = await runReal(
        [
          { name: "extra/a/attachment", payload: ATTACHMENT },
          { name, payload: MESSAGE },
        ],
        `window.stuck = "ArrowLeft";`,
      );
      expect(error).toMatch(/the divider between the Builder's panes stays at 70%, not 50%/);
      expect(log.filter((l) => l.startsWith("snap"))).toHaveLength(1);
    },
  );

  it.each(["extra/section/a@full", "extra/section/a@open"])(
    "refuses %s in a preview of another width",
    async (name) => {
      const { error } = await runReal(
        [{ name, payload: MESSAGE }],
        `window.pane = 1000; split(50);`,
      );
      expect(error).toMatch(
        /extra\/section\/a@\w+: the Builder's preview is 406px wide, not 512px/,
      );
    },
  );

  // The Builder's pane loses 8px to its scrollbar under a tall message, until the capture hides it.
  const SCROLLING_PANE = () => {
    const pane = document.createElement("div");
    const card = document.getElementById("card")!;
    card.before(pane);
    pane.append(card);
    pane.id = "pane";
    const style = document.createElement("style");
    style.textContent = `
      #pane { box-sizing: border-box; width: 552px; height: 100px; overflow-y: auto; }
      #pane:not([data-sbk-noscrollbar]) { padding-right: 8px; }
      #card { width: auto !important; }
      #stage > div { width: auto !important; height: 900px; }`;
    document.head.append(style);
  };

  it("captures a tall message, whose scrollbar makes the preview narrower at first", async () => {
    const { error, results } = await runReal(
      [{ name: "extra/section/tall", payload: MESSAGE }],
      SCROLLING_PANE,
    );
    expect(error).toBeUndefined();
    expect(Object.keys(results)).toEqual(["extra/section/tall"]);
  });

  it("loads a message again when the Builder kept showing the modal before it", async () => {
    const modal = { type: "modal", title: { type: "plain_text", text: "Hi" }, blocks: [] };
    const { error, log } = await runReal(
      [
        { name: "extra/modal/alert", payload: modal },
        { name: "extra/section/a", payload: MESSAGE },
      ],
      () => {
        // Draws the modal again, with other markup, the first time it is given the message.
        const cm = (document.querySelector(".CodeMirror") as any).CodeMirror;
        const set = cm.setValue;
        let kept = false;
        cm.setValue = function (v: string) {
          if (kept || !v.includes("divider")) return set.call(this, v);
          kept = true;
          document.querySelector("#stage > div")!.append("Again");
        };
      },
    );
    expect(error).toBeUndefined();
    expect(log.filter((l) => l.startsWith("snap"))).toEqual([
      "snap p-bkb_preview_modal 520px",
      "snap p-bkb_preview__message 512px",
    ]);
  });

  it("stops when the divider passes half from both sides", async () => {
    const { error } = await runReal(
      [{ name: "extra/section/a", payload: MESSAGE }],
      `split(52.5);`,
    );
    expect(error).toMatch(/the divider between the Builder's panes stays at [\d.]+%, not 50%/);
  });

  it("puts the divider at half from an odd value", async () => {
    const { error, log } = await runReal(
      [{ name: "extra/section/a", payload: MESSAGE }],
      `split(53);`,
    );
    expect(error).toBeUndefined();
    expect(log).toEqual(["snap p-bkb_preview__message 512px"]);
  });

  it("refuses an attachment whose preview gets another width before the snapshot", async () => {
    const { error } = await runReal([{ name: "extra/a/attachment", payload: ATTACHMENT }], () => {
      const w = window as unknown as { snap: () => Promise<string> };
      const { snap } = w;
      w.snap = async () =>
        `${await snap()}<script type="application/json" id="sbk-reference-meta">{"surface":"message","width":600}</script>`;
    });
    expect(error).toMatch(/extra\/a\/attachment: the Builder's preview is 600px wide, not 660px/);
  });

  it("clears the preview before each attachment, so none keeps the bar of an earlier one", async () => {
    const blocks = [{ type: "section", text: { type: "mrkdwn", text: "Inside" } }];
    const { error, log } = await runReal(
      [
        { name: "extra/a/hex", payload: { attachments: [{ color: "#2eb886", blocks }] } },
        { name: "extra/a/good", payload: { attachments: [{ color: "good", blocks }] } },
      ],
      () => {
        const w = window as unknown as { log: string[] };
        const cm = (document.querySelector(".CodeMirror") as any).CodeMirror;
        const set = cm.setValue;
        cm.setValue = function (v: string) {
          w.log.push(`payload ${JSON.parse(v).attachments[0].color ?? "neutral"}`);
          return set.call(this, v);
        };
      },
    );
    expect(error).toBeUndefined();
    expect(log.filter((l) => l.startsWith("payload"))).toEqual([
      "payload neutral",
      "payload #2eb886",
      "payload neutral",
      "payload good",
    ]);
  });

  it("refuses blocks with an attachment, which the Builder leaves out", async () => {
    const blocks = [{ type: "divider" }];
    const { error, log } = await runReal([
      { name: "extra/message/both", payload: { blocks, attachments: [{ blocks }] } },
    ]);
    expect(error).toMatch(
      /extra\/message\/both: the Builder leaves out the attachments of a message with blocks/,
    );
    expect(log.some((l) => l.startsWith("snap"))).toBe(false);
  });

  it("refuses several attachments, of which the Builder previews the first", async () => {
    const attachment = { blocks: [{ type: "divider" }] };
    const { error, log } = await runReal([
      { name: "extra/message/two", payload: { attachments: [attachment, attachment] } },
    ]);
    expect(error).toMatch(/extra\/message\/two: the Builder previews only the first attachment/);
    expect(log.some((l) => l.startsWith("snap"))).toBe(false);
  });

  it("captures a mobile message right after a modal, whose surface disables the size menu", async () => {
    const { error, log } = await runReal([
      {
        name: "extra/modal/alert",
        payload: { type: "modal", title: { type: "plain_text", text: "Hi" }, blocks: [] },
      },
      {
        name: "catalog/section/plain-text@mobile",
        payload: { blocks: [{ type: "divider" }] },
      },
    ]);
    expect(error).toBeUndefined();
    expect(log.filter((l) => l.startsWith("snap"))).toEqual([
      "snap p-bkb_preview_modal 520px",
      "snap p-bkb_preview__message 400px",
    ]);
  });

  it("refuses a mobile capture of a surface the Builder previews only at desktop width", async () => {
    const { error, log } = await runReal([
      {
        name: "contexts/button/home@mobile",
        payload: { type: "home", blocks: [{ type: "divider" }] },
      },
    ]);
    expect(error).toMatch(/home@mobile: the Builder previews App Home only at desktop width/);
    expect(log.some((l) => l.startsWith("snap"))).toBe(false);
  });

  // `catalog/agents/message-feedback@hover-feedback-1+dark` stopped a weekly run with "the preview
  // has no feedback-1": the item before it had the same payload, so the neutral payload's divider
  // passed for a preview that had settled (21 December 2026).
  it("waits for a slow preview to replace the neutral payload, also when the payload repeats", async () => {
    const payload = {
      blocks: [{ type: "actions", elements: [{ type: "button", action_id: "approve" }] }],
    };
    const { results, error } = await runReal(
      [
        { name: "catalog/actions/button", payload },
        { name: "catalog/actions/button@dark", payload },
      ],
      () => ((window as unknown as { previewLag: number }).previewLag = 1000),
    );
    expect(error).toBeUndefined();
    expect(results["catalog/actions/button"]).toContain('"action_id": "approve"');
    expect(results["catalog/actions/button@dark"]).toContain('"action_id": "approve"');
  });

  it("starts on a Builder that already shows the neutral payload", async () => {
    const { results, error } = await runReal(
      [
        {
          name: "catalog/actions/button",
          payload: {
            blocks: [{ type: "actions", elements: [{ type: "button", action_id: "approve" }] }],
          },
        },
      ],
      async () => {
        const editor = document.querySelector(".CodeMirror") as unknown as {
          CodeMirror: { setValue(v: string): void };
        };
        editor.CodeMirror.setValue(JSON.stringify({ blocks: [{ type: "divider" }] }, null, 2));
        while (!document.querySelector("#stage")!.textContent!.includes("divider"))
          await new Promise((r) => setTimeout(r, 10));
      },
    );
    expect(error).toBeUndefined();
    expect(results["catalog/actions/button"]).toContain('"action_id": "approve"');
  });

  it("captures the same payload twice in a row without waiting for the preview to change", async () => {
    const payload = { blocks: [{ type: "divider" }] };
    const started = Date.now();
    const { results } = await runReal([
      { name: "catalog/section/plain-text", payload },
      { name: "catalog/section/plain-text@dark", payload },
    ]);
    expect(Object.keys(results)).toHaveLength(2);
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});

describe("capture.js with a payload the Builder doesn't draw", () => {
  // The weekly run of 22 December 2026 saved the preview the Builder keeps as the capture of
  // `extra/fidelity/workflow-button/mixed` and three other fixtures.
  const strict = () => {
    (window as unknown as { strict: boolean }).strict = true;
    document.querySelector("#stage > div")!.innerHTML =
      '<div class="p-sui-bkb_previews-blocks"><div class="p-bkb_preview__block"><div data-qa="bkb_block_name">sample</div></div></div>';
  };
  const section = (text: string) => ({ blocks: [{ type: "section", text }] });
  const rejected = {
    blocks: [{ type: "actions", elements: [{ type: "workflow_button", action_id: "run" }] }],
  };
  const kept = () =>
    page.evaluate(() =>
      Object.keys(
        (window as unknown as { sbkCaptureOutput: { references: object } }).sbkCaptureOutput
          .references,
      ),
    );

  it("stops with the Builder's message on a rejected payload and saves no preview", async () => {
    const { error, log } = await runReal(
      [
        { name: "extra/section/a", payload: section("a") },
        { name: "extra/fidelity/workflow-button/mixed", payload: rejected },
      ],
      strict,
    );
    expect(error).toBe(
      "Error: extra/fidelity/workflow-button/mixed: the Builder rejected the payload: Invalid trigger url. (line 7)",
    );
    expect(await kept()).toEqual(["extra/section/a"]);
    expect(log.filter((l) => l.startsWith("snap"))).toHaveLength(1);
  });

  it("stops on a rejected payload that is the first one the page is given", async () => {
    const { error } = await runReal(
      [
        {
          name: "extra/fidelity/message-attachments/mixed",
          payload: { blocks: [{ type: "section", text: "workflow_button" }] },
        },
      ],
      strict,
    );
    expect(error).toMatch(/message-attachments\/mixed: the Builder rejected the payload: Invalid/);
    expect(await kept()).toEqual([]);
  });

  it("captures a valid payload while the alert of a rejected one is still up", async () => {
    const { error, results } = await runReal(
      [{ name: "extra/section/a", payload: section("a") }],
      async () => {
        (window as unknown as { strict: boolean }).strict = true;
        document.querySelector("#stage > div")!.innerHTML =
          '<div class="p-sui-bkb_previews-blocks"><div class="p-bkb_preview__block"><div data-qa="bkb_block_name">sample</div></div></div>';
        const editor = document.querySelector(".CodeMirror") as unknown as {
          CodeMirror: { setValue(v: string): void };
        };
        editor.CodeMirror.setValue('{"blocks":[{"type":"workflow_button"}]}');
        while (!document.querySelector(".c-alert--level_error"))
          await new Promise((r) => setTimeout(r, 10));
      },
    );
    expect(error).toBeUndefined();
    expect(results["extra/section/a"]).toContain('"text":"a"');
  });

  it("doesn't capture the earlier preview while the Builder is still loading the payload", async () => {
    const { error, results } = await runReal(
      [
        { name: "extra/section/a", payload: section("a") },
        { name: "extra/section/slow", payload: section("slow") },
      ],
      strict,
    );
    expect(error).toBeUndefined();
    expect(results["extra/section/slow"]).toContain('"text":"slow"');
  });

  it("stops when Slack's server fails on the payload, which the Builder doesn't say", async () => {
    const { error } = await runReal(
      [
        { name: "extra/section/a", payload: section("a") },
        {
          name: "extra/file/remote-file.unverified",
          payload: { blocks: [{ type: "file", external_id: "F0123456789", source: "remote" }] },
        },
      ],
      strict,
    );
    expect(error).toBe(
      "Error: extra/file/remote-file.unverified: Slack's server didn't check the payload: internal_error",
    );
    expect(await kept()).toEqual(["extra/section/a"]);
  });

  for (const [text, reason] of [
    ["gets a 502", "HTTP 502"],
    ["gets a page", "HTTP 200"],
    ["is dropped", "no answer"],
    ["times out", "no answer"],
    ["is aborted", "no answer"],
  ] as const)
    it(`saves no preview when Slack's check ${text}`, async () => {
      const { error } = await runReal(
        [
          { name: "extra/section/a", payload: section("a") },
          { name: "extra/section/b", payload: section(text) },
        ],
        strict,
      );
      expect(error).toBe(
        `Error: extra/section/b: Slack's server didn't check the payload: ${reason}`,
      );
      expect(await kept()).toEqual(["extra/section/a"]);
    });

  it("captures a payload whose check fails once and then passes", async () => {
    const { error, results } = await runReal(
      [
        { name: "extra/section/a", payload: section("a") },
        { name: "extra/section/b", payload: section("fails once") },
      ],
      strict,
    );
    expect(error).toBeUndefined();
    expect(results["extra/section/b"]).toContain('"text":"fails once"');
  });

  it("doesn't charge a failed check of an earlier payload to the next one", async () => {
    // The Builder is still asking again about the earlier payload when the next one is drawn; a
    // long settle keeps the capture open until its last failure is in.
    const { error, results } = await runReal(
      [{ name: "extra/section/a", payload: section("a") }],
      async () => {
        const w = window as unknown as { strict: boolean; asked?: number };
        w.strict = true;
        document.querySelector("#stage > div")!.innerHTML =
          '<div class="p-sui-bkb_previews-blocks"><div class="p-bkb_preview__block"><div data-qa="bkb_block_name">sample</div></div></div>';
        const editor = document.querySelector(".CodeMirror") as unknown as {
          CodeMirror: { setValue(v: string): void };
        };
        editor.CodeMirror.setValue('{"blocks":[{"type":"file","source":"remote"}]}');
        while (!w.asked) await new Promise((r) => setTimeout(r, 5));
      },
      1000,
    );
    expect(error).toBeUndefined();
    expect(results["extra/section/a"]).toContain('"text":"a"');
    expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(4);
  });

  it("has a payload checked that the page already holds, as after a reload", async () => {
    const { error, results } = await runReal(
      [{ name: "extra/section/a", payload: section("a") }],
      () => {
        (window as unknown as { strict: boolean }).strict = true;
        document.querySelector("#stage > div")!.innerHTML =
          '<div class="p-sui-bkb_previews-blocks"><div class="p-bkb_preview__block"><div data-qa="bkb_block_name">sample</div></div></div>';
        const editor = document.querySelector(".CodeMirror") as unknown as {
          CodeMirror: { value: string };
        };
        const held = JSON.stringify({ blocks: [{ type: "section", text: "a" }] }, null, 2);
        editor.CodeMirror.value = held;
        location.hash = encodeURIComponent(held);
      },
    );
    expect(error).toBeUndefined();
    expect(results["extra/section/a"]).toContain('"text":"a"');
  });

  it("captures the payload it uses as a neutral one elsewhere when the page already holds it", async () => {
    const { error, results } = await runReal(
      [{ name: "catalog/structure/divider", payload: { blocks: [{ type: "divider" }] } }],
      () => {
        (window as unknown as { strict: boolean }).strict = true;
        document.querySelector("#stage > div")!.innerHTML =
          '<div class="p-sui-bkb_previews-blocks"><div class="p-bkb_preview__block"><div data-qa="bkb_block_name">sample</div></div></div>';
        const editor = document.querySelector(".CodeMirror") as unknown as {
          CodeMirror: { value: string };
        };
        const held = JSON.stringify({ blocks: [{ type: "divider" }] }, null, 2);
        editor.CodeMirror.value = held;
        location.hash = encodeURIComponent(held);
      },
    );
    expect(error).toBeUndefined();
    expect(results["catalog/structure/divider"]).toContain('"type":"divider"');
  });

  it("has no fixture with a neutral payload", async () => {
    const source = /const NEUTRAL = (\{[\s\S]*?\n {2}\});/.exec(CAPTURE)![1]!;
    const neutral = Object.values(new Function(`return ${source}`)() as Record<string, unknown>);
    expect(neutral).toHaveLength(4);
    const fixtures = [...(await readPayloads())];
    expect(fixtures.length).toBeGreaterThan(300);
    const equal = fixtures.filter(([, payload]) => neutral.some((n) => Bun.deepEquals(n, payload)));
    expect(equal.map(([name]) => name)).toEqual([]);
  });

  for (const [what, setup] of [
    ["in a form it can't read", () => Object.assign(window, { field: "other" })],
    ["with something added", () => Object.assign(window, { extra: true })],
  ] as const)
    it(`saves no preview when the payload is posted ${what}`, async () => {
      const { error } = await runReal(
        [{ name: "extra/section/a", payload: section("a") }],
        setup,
        100,
        strict,
      );
      expect(error).toBe(
        "Error: extra/section/a: Slack's server didn't check the payload: it was asked about a payload capture.js didn't load",
      );
      expect(await kept()).toEqual([]);
    });

  for (const type of ["modal", "home"])
    it(`reads the check of a ${type}, which is posted as a view`, async () => {
      const view = (text: string) => ({ type, ...section(text) });
      const { error } = await runReal(
        [
          { name: `extra/${type}/a`, payload: view("a") },
          { name: `extra/${type}/b`, payload: view("gets a 502") },
        ],
        strict,
      );
      expect(error).toBe(
        `Error: extra/${type}/b: Slack's server didn't check the payload: HTTP 502`,
      );
      expect(await kept()).toEqual([`extra/${type}/a`]);
    });

  it("saves no preview while a check is under way, also when nothing is marked as loading", async () => {
    const { error, results } = await runReal(
      [
        { name: "extra/section/a", payload: section("a") },
        { name: "extra/section/b", payload: section("fails once, slow") },
      ],
      () => Object.assign(window, { unmarks: true }),
      100,
      strict,
    );
    expect(error).toBeUndefined();
    expect(results["extra/section/b"]).toContain('"text":"fails once, slow"');
  });

  it("doesn't take an alert block in the preview for the Builder's alert", async () => {
    const { error, results } = await runReal(
      [
        { name: "extra/modal/alert", payload: { blocks: [{ type: "alert", text: "Heads up" }] } },
        { name: "extra/section/slow", payload: section("slow") },
      ],
      strict,
    );
    expect(error).toBeUndefined();
    expect(results["extra/section/slow"]).toContain('"text":"slow"');
  });

  it("leaves the page's XMLHttpRequest as it was, also after a payload that stopped it", async () => {
    const { error } = await runReal(
      [{ name: "extra/fidelity/workflow-button/mixed", payload: rejected }],
      () => {
        const w = window as unknown as { strict: boolean; native: unknown[] };
        w.strict = true;
        document.querySelector("#stage > div")!.innerHTML =
          '<div class="p-sui-bkb_previews-blocks"></div>';
        w.native = [XMLHttpRequest.prototype.open, XMLHttpRequest.prototype.send];
      },
    );
    expect(error).toContain("the Builder rejected the payload");
    expect(
      await page.evaluate(() => {
        const [open, send] = (window as unknown as { native: unknown[] }).native;
        return [XMLHttpRequest.prototype.open === open, XMLHttpRequest.prototype.send === send];
      }),
    ).toEqual([true, true]);
  });

  it("stops on an attachment the Builder accepts and draws none of the blocks of", async () => {
    const { error } = await runReal(
      [
        {
          name: "extra/ghost/attachment",
          payload: { attachments: [{ blocks: [{ type: "ghost" }] }] },
        },
      ],
      strict,
    );
    expect(error).toBe(
      "Error: extra/ghost/attachment: the Builder drew none of the payload's blocks",
    );
    expect(await kept()).toEqual([]);
  });

  it("stops on a payload the Builder accepts and draws none of the blocks of", async () => {
    const { error } = await runReal(
      [{ name: "extra/ghost/default", payload: { blocks: [{ type: "ghost" }] } }],
      strict,
    );
    expect(error).toBe("Error: extra/ghost/default: the Builder drew none of the payload's blocks");
    expect(await kept()).toEqual([]);
  });

  it("captures a payload without blocks, which is meant to be empty", async () => {
    const { error } = await runReal(
      [{ name: "extra/modal/empty", payload: { blocks: [] } }],
      strict,
    );
    expect(error).toBeUndefined();
    expect(await kept()).toEqual(["extra/modal/empty"]);
  });
});

/**
 * A select whose field is an input, as in the Builder: a click opens its list, and the snapshot
 * records which element has focus. `cancel` makes the field cancel mousedown, as a control that
 * keeps focus elsewhere does.
 */
const focusBuilder = (
  cancel: boolean,
) => `<!doctype html><html class="sk-client-theme--light"><body>
  <div class="p-bkb_preview__message" style="width:512px"><input class="c-select_input" aria-label="Pick"></div>
  <script>
    const field = document.querySelector(".c-select_input");
    if (${cancel}) field.addEventListener("mousedown", (e) => e.preventDefault());
    field.addEventListener("click", () => {
      const portal = document.createElement("div");
      portal.className = "ReactModalPortal";
      portal.innerHTML = '<div class="ReactModal__Overlay c-popover"><div class="ReactModal__Content" style="height:40px">Option</div></div>';
      document.body.append(portal);
    });
    window.adapter = {
      load: async () => {}, theme: () => "light", setTheme: async () => {},
      previewSize: () => "desktop", setPreviewSize: async () => {},
    };
    window.snap = async () => document.activeElement?.className || "none";
  </script>
</body></html>`;

async function focusedAtSnap(cancel: boolean) {
  page = await browser.newPage();
  await page.setContent(focusBuilder(cancel));
  await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
  return page.evaluate(async () => {
    const w = window as unknown as {
      capture: (o: unknown) => Promise<Record<string, string>>;
      adapter: unknown;
      snap: unknown;
    };
    const results = await w.capture({
      items: [{ name: "catalog/section/static-select@open", payload: {} }],
      snap: w.snap,
      adapter: w.adapter,
      settle: 0,
    });
    return results["catalog/section/static-select@open"];
  });
}

// A real click focuses the field it opens, so Slack draws its focus ring around an open select. A
// dispatched mousedown doesn't move focus, which left half the @open references without the ring.
describe("capture.js opening a control", () => {
  it("focuses the control it opens, as a real click does", async () => {
    expect(await focusedAtSnap(false)).toBe("c-select_input");
  });

  it("leaves focus alone when the control cancels mousedown, as a browser does", async () => {
    expect(await focusedAtSnap(true)).toBe("none");
  });
});

describe("capture.js", () => {
  it("loads each fixture, sets the theme and width its name asks for, opens it and snapshots", async () => {
    const { results, log } = await run([
      { name: "catalog/section/static-select", payload: { blocks: [1] } },
      { name: "catalog/section/static-select@open+mobile+dark", payload: { blocks: [1] } },
    ]);
    expect(Object.keys(results)).toEqual([
      "catalog/section/static-select",
      "catalog/section/static-select@open+mobile+dark",
    ]);
    expect(log).toEqual([
      'load {"blocks":[1]}',
      "snap closed light desktop",
      "theme dark",
      'load {"blocks":[1]}',
      "size mobile",
      "snap open dark mobile",
    ]);
  });

  it("closes an opened popover after its snapshot, so the next capture starts closed", async () => {
    const { log } = await run([
      { name: "catalog/section/static-select@open", payload: {} },
      { name: "catalog/section/static-select", payload: {} },
    ]);
    expect(log.filter((l) => l.startsWith("snap"))).toEqual([
      "snap open light desktop",
      "snap closed light desktop",
    ]);
  });

  // A fixture names a Slack file by a placeholder URL; the capture swaps in the real file's link,
  // kept in a git-ignored local file, so only the Builder ever sees it.
  it("loads a payload with the placeholders swapped for the given values", async () => {
    const { log } = await run(
      [{ name: "catalog/image/slack-image", payload: { blocks: [{ url: "PLACEHOLDER" }] } }],
      { PLACEHOLDER: "https://example.test/real.png" },
    );
    expect(log[0]).toBe('load {"blocks":[{"url":"https://example.test/real.png"}]}');
  });

  it("refuses a name it can't reproduce instead of capturing the wrong state", async () => {
    // Not `expect(...).rejects`: on a Playwright error Bun's matcher spins the CPU, for seconds
    // on Linux and sometimes for good, which held CI's render job until its time limit.
    const error = await run([{ name: "catalog/actions/button@dark+open", payload: {} }]).then(
      () => undefined,
      (e: Error) => e.message,
    );
    expect(error).toMatch(/not a canonical reference name/);
  });
});

/**
 * A stand-in whose page, like the Builder late in a long session, can append a stylesheet that
 * repeats an earlier rule. Repeating `.picker { margin: 0 -8px }` moves it after
 * `.slack-picker { margin: 0 }` in the cascade, so it wins where it lost on a fresh page.
 */
const DRIFT_BUILDER = `<!doctype html><html class="sk-client-theme--light"><head>
  <style>.picker { margin: 0 -8px; } .slack-picker { margin: 0; }</style>
</head><body>
  <div class="p-bkb_preview__message" style="width:512px"><div class="picker slack-picker">Pick</div></div>
  <script>
    window.log = [];
    window.adapter = {
      load: async (payload) => {
        if (payload.append) {
          const style = document.createElement("style");
          style.textContent = payload.append;
          document.head.append(style);
        }
      },
      theme: () => "light",
      setTheme: async () => {},
      previewSize: () => "desktop",
      setPreviewSize: async () => {},
    };
    window.snap = async () => { window.log.push("snap"); return "<html></html>"; };
  </script>
</body></html>`;

async function runDrift(appends: string[]) {
  page = await browser.newPage();
  await page.setContent(DRIFT_BUILDER);
  await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
  return page.evaluate(async (list) => {
    const w = window as unknown as {
      capture: (o: unknown) => Promise<unknown>;
      adapter: unknown;
      snap: unknown;
      log: string[];
    };
    // One capture call per item, the way a page-side runner drives it, so the stylesheet
    // inventory has to outlive a single call.
    for (const [i, append] of list.entries()) {
      try {
        await w.capture({
          items: [{ name: `catalog/section/plain-text-${i}`, payload: { append } }],
          snap: w.snap,
          adapter: w.adapter,
          settle: 0,
        });
      } catch (e) {
        return { error: String(e), log: w.log };
      }
    }
    return { error: undefined, log: w.log };
  }, appends);
}

describe("capture.js against stylesheets the Builder loads during a session", () => {
  it("captures when a later stylesheet only adds rules of its own", async () => {
    const { error, log } = await runDrift(["", ".helper { color: red; }", ""]);
    expect(error).toBeUndefined();
    expect(log).toEqual(["snap", "snap", "snap"]);
  });

  // Rendering a chart on a fresh Builder load brings a sheet that repeats hundreds of the message
  // chrome's rules. Where nothing in the preview matches them, or the repeat leaves every value as
  // it was, the cascade is the fresh page's and the capture goes ahead.
  it("captures when a repeated rule styles nothing in the preview", async () => {
    const { error, log } = await runDrift(["", ".message-actions { margin: 0 -8px; }"]);
    expect(error).toBeUndefined();
    expect(log).toEqual(["snap", "snap"]);
  });

  it("captures when a repeated rule matches but every value stays the same", async () => {
    const { error } = await runDrift(["", ".slack-picker { margin: 0; }"]);
    expect(error).toBeUndefined();
  });

  it("keeps refusing on the next item, and catches a sheet that arrives during the snapshot", async () => {
    page = await browser.newPage();
    await page.setContent(DRIFT_BUILDER);
    await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
    const errors = await page.evaluate(async () => {
      const w = window as unknown as Record<string, any>;
      const once = async (append: string, snap = w.snap) => {
        try {
          await w.capture({
            items: [{ name: "catalog/section/plain-text", payload: { append } }],
            snap,
            adapter: w.adapter,
            settle: 0,
          });
          return "ok";
        } catch (e) {
          return String(e);
        }
      };
      const fresh = await once("");
      const repeated = await once(".picker { margin: 0 -8px; }");
      const next = await once("");
      return { fresh, repeated, next };
    });
    expect(errors.fresh).toBe("ok");
    expect(errors.repeated).toMatch(/before the snapshot/);
    expect(errors.next).toMatch(/before the snapshot/);

    page = await browser.newPage();
    await page.setContent(DRIFT_BUILDER);
    await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
    const during = await page.evaluate(async () => {
      const w = window as unknown as Record<string, any>;
      try {
        await w.capture({
          items: [{ name: "catalog/section/plain-text", payload: {} }],
          // The chart's sheet arrives while the preview is being frozen.
          snap: async () => {
            const style = document.createElement("style");
            style.textContent = ".picker { margin: 0 -8px; }";
            document.head.append(style);
            return "<html></html>";
          },
          adapter: w.adapter,
          settle: 0,
        });
        return "ok";
      } catch (e) {
        return String(e);
      }
    });
    expect(during).toMatch(/while it snapshotted/);
  });

  it("refuses to snapshot once a later stylesheet repeats a rule the page already has", async () => {
    const { error, log } = await runDrift(["", ".picker { margin: 0 -8px; }"]);
    expect(error).toMatch(/plain-text-1: .*\.picker \{ margin/);
    expect(error).toMatch(/reload the Builder/);
    expect(log).toEqual(["snap"]);
  });
});

/**
 * A stand-in for the Builder's state keeping: each multi-select remembers its chips by block and
 * action id across payloads. `forget` says whether unmounting an element (a payload without it)
 * drops what it remembered, as a neutral payload is meant to make it.
 */
const stateBuilder = (forget: boolean) => `<!doctype html><html><body>
  <div class="p-bkb_preview__message" style="width:512px"></div>
  <script>
    window.log = [];
    const kept = new Map();
    window.adapter = {
      load: async (payload) => {
        const els = (payload.blocks ?? []).flatMap((b) => b.elements ?? []);
        window.log.push("load " + (els.length ? els.map((e) => e.action_id).join(",") : "neutral"));
        if (${forget}) for (const k of [...kept.keys()]) if (!els.some((e) => e.action_id === k)) kept.delete(k);
        const preview = document.querySelector(".p-bkb_preview__message");
        preview.innerHTML = els.map((e) => {
          const chips = kept.get(e.action_id) ?? (e.initial_options ?? []).map((o) => o.value);
          kept.set(e.action_id, chips);
          return '<div role="combobox">' + chips.map((c) => '<span class="c-token">' + c + "</span>").join("") + "</div>";
        }).join("");
      },
      theme: () => "light", setTheme: async () => {},
      previewSize: () => "desktop", setPreviewSize: async () => {},
    };
    window.snap = async () => document.querySelector(".p-bkb_preview__message").innerHTML;
  </script>
</body></html>`;

const multi = (initial: string[]) => ({
  blocks: [
    {
      type: "actions",
      block_id: "colours",
      elements: [
        {
          type: "multi_static_select",
          action_id: "multi",
          options: ["Red", "Blue"].map((v) => ({
            text: { type: "plain_text", text: v },
            value: v,
          })),
          initial_options: initial.map((v) => ({
            text: { type: "plain_text", text: v },
            value: v,
          })),
        },
      ],
    },
  ],
});

async function runState(forget: boolean, items: { name: string; payload: unknown }[]) {
  page = await browser.newPage();
  await page.setContent(stateBuilder(forget));
  await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
  return page.evaluate(async (list) => {
    const w = window as unknown as Record<string, any>;
    const errors: string[] = [];
    // One call per item, as a runner does.
    for (const item of list)
      await w
        .capture({ items: [item], snap: w.snap, adapter: w.adapter, settle: 0 })
        .catch((e: Error) => errors.push(String(e)));
    return { errors, log: w.log, refs: w.sbkCaptureOutput.references };
  }, items);
}

describe("capture.js against the Builder keeping element state across payloads", () => {
  const items = [
    { name: "extra/payloads/selects", payload: multi(["Red"]) },
    { name: "extra/input/more-selects", payload: multi([]) },
  ];

  it("loads a neutral payload first, so a later payload starts without the earlier chips", async () => {
    const { errors, log, refs } = await runState(true, items);
    expect(errors).toEqual([]);
    expect(log).toEqual(["load neutral", "load multi", "load neutral", "load multi"]);
    expect(refs["extra/input/more-selects"]).not.toContain("c-token");
  });

  it("starts a block that keeps its own state, a plan, from a neutral payload too", async () => {
    // A plan has no element with an action id, but the Builder keeps whether it's expanded by its
    // block id: plan@mobile was captured expanded after plan@expanded.
    page = await browser.newPage();
    await page.setContent(`<!doctype html><html><body>
      <div class="p-bkb_preview__message" style="width:512px"></div>
      <script>
        window.log = [];
        window.expanded = new Map();
        window.adapter = {
          load: async (payload) => {
            const plans = (payload.blocks ?? []).filter((b) => b.type === "plan");
            window.log.push("load " + (plans.length ? "plan" : "neutral"));
            for (const k of [...window.expanded.keys()]) if (!plans.some((p) => p.block_id === k)) window.expanded.delete(k);
            document.querySelector(".p-bkb_preview__message").innerHTML = plans
              .map((p) => '<button aria-expanded="' + (window.expanded.get(p.block_id) ?? false) + '">Plan</button>')
              .join("");
          },
          theme: () => "light", setTheme: async () => {},
          previewSize: () => "desktop", setPreviewSize: async () => {},
        };
        window.snap = async () => document.querySelector(".p-bkb_preview__message").innerHTML;
      </script>
    </body></html>`);
    await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
    const payload = { blocks: [{ type: "plan", block_id: "p1", title: "Plan", tasks: [] }] };
    const refs = await page.evaluate(async (p) => {
      const w = window as unknown as Record<string, any>;
      await w.capture({
        items: [{ name: "catalog/agents/plan", payload: p }],
        snap: w.snap,
        adapter: w.adapter,
        settle: 0,
      });
      // An earlier item expanded the plan, as plan@expanded does.
      w.expanded.set("p1", true);
      await w.capture({
        items: [{ name: "catalog/agents/plan-again", payload: p }],
        snap: w.snap,
        adapter: w.adapter,
        settle: 0,
      });
      return w.sbkCaptureOutput.references;
    }, payload);
    expect(refs["catalog/agents/plan-again"]).toContain('aria-expanded="false"');
  });

  it("starts an image block from a neutral payload, not a section showing an image element", async () => {
    // An image block's title hides and shows the image, a state the Builder keeps; an image
    // element (a section's accessory, a context's) has no state.
    const image = { type: "image", image_url: "https://example.com/a.png", alt_text: "A" };
    const section = { type: "section", text: { type: "mrkdwn", text: "Hi" }, accessory: image };
    const { log } = await runState(true, [
      { name: "a/section", payload: { blocks: [section] } },
      {
        name: "a/image",
        payload: { blocks: [{ ...image, title: { type: "plain_text", text: "T" } }] },
      },
    ]);
    expect(log).toEqual(["load neutral", "load neutral", "load neutral"]);
  });

  it("starts a chart from a neutral payload, so it isn't left scrolled by the item before", async () => {
    // The Builder keeps a chart's scroll position by block id: area-multi-series@mobile was
    // captured 60px scrolled, where @hover-menu-1+mobile had left it (17 December 2026).
    const chart = {
      type: "data_visualization",
      block_id: "viz",
      title: "T",
      chart: { type: "area", series: [] },
    };
    const { log } = await runState(true, [{ name: "a/chart", payload: { blocks: [chart] } }]);
    expect(log).toEqual(["load neutral", "load neutral"]);
  });

  it("stops when the preview still shows state its payload doesn't set", async () => {
    const { errors } = await runState(false, items);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(
      /more-selects: the Builder kept state from an earlier item \(chips: 1, expected 0\)/,
    );
  });

  it("keeps what was captured across a reload of the Builder", async () => {
    page = await browser.newPage();
    await page.goto("about:blank");
    // IndexedDB needs an origin; a data URL page has none, so serve the stand-in from a route.
    await page.route("https://builder.test/", (route) =>
      route.fulfill({ contentType: "text/html", body: stateBuilder(true) }),
    );
    await page.goto("https://builder.test/");
    const once = async (name: string) => {
      // Pasted again after the reload, as the maintainer does.
      if (!(await page.evaluate(() => "capture" in window)))
        await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
      return page.evaluate(async (n) => {
        const w = window as unknown as Record<string, any>;
        await w.capture({
          items: [{ name: n, payload: { blocks: [] } }],
          snap: w.snap,
          adapter: w.adapter,
          settle: 0,
        });
        return Object.keys(w.sbkCaptureOutput.references);
      }, name);
    };
    await once("catalog/actions/button");
    await page.reload();
    expect(await once("catalog/actions/button@dark")).toEqual([
      "catalog/actions/button",
      "catalog/actions/button@dark",
    ]);
    await page.evaluate(() => (window as unknown as Record<string, any>).sbkCaptureReset());
    await page.close();
  });
});

describe("capture.js opening a multi-select that shows chips", () => {
  it("asks for a click past the chips, then gives up with a clear message", async () => {
    page = await browser.newPage();
    await page.setContent(stateBuilder(true));
    await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
    const error = await page.evaluate(
      async (payload) => {
        const w = window as unknown as Record<string, any>;
        return w
          .capture({
            items: [{ name: "extra/payloads/selects@open", payload }],
            snap: w.snap,
            adapter: w.adapter,
            settle: 0,
            chipTimeout: 500,
          })
          .then(
            () => "",
            (e: Error) => String(e),
          );
      },
      multi(["Red"]),
    );
    expect(error).toMatch(/shows chips and the Builder doesn't open its list/);
  });
});

/**
 * A section accessory's multi-select as the Builder draws it (December 2026): a c-button holding
 * the placeholder, with no select input or combobox, which opens Slack's selection dialog.
 */
const accessoryMultiSelectBuilder = (
  portal: string,
) => `<!doctype html><html class="sk-client-theme--light"><body>
  <div class="p-bkb_preview__message" style="width:512px">
    <div class="p-section_block p-section_block--has_accessory"><div class="p-section_block__accessory">
      <button class="c-button c-button--outline c-button--small" type="button"><span data-qa="bk-multi_select_input">Select options</span></button>
    </div></div>
  </div>
  <script>
    window.log = [];
    document.querySelector(".c-button").addEventListener("click", () => {
      const portal = document.createElement("div");
      portal.className = "${portal}";
      portal.innerHTML = '<div class="ReactModal__Overlay c-dialog"><div role="dialog" class="ReactModal__Content c-dialog__content" style="height:208px">Select options</div></div>';
      document.body.append(portal);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") document.querySelectorAll(".${portal}").forEach((p) => p.remove());
    });
    window.adapter = {
      load: async () => {},
      theme: () => "light",
      setTheme: async () => {},
      previewSize: () => "desktop",
      setPreviewSize: async () => {},
    };
    window.snap = async () => {
      const shown = document.querySelector('.${portal} [role="dialog"]') ? "dialog" : "closed";
      window.log.push("snap " + shown);
      return "<html>" + shown + "</html>";
    };
  </script>
</body></html>`;

describe("capture.js opening a section accessory's multi-select", () => {
  // Its @open shows the selection dialog the button opens, as ours does (states.ts OPEN_STATES).
  // Before, capture.js found no select to open and waited for a person, so an unattended run gave
  // the reference up.
  // Slack has moved the dialog to a Slack Kit modal's portal (28 December 2026).
  it.each([["ReactModalPortal"], ["c-sk-modal_portal"]])(
    "opens the selection dialog in .%s by itself and snapshots it",
    async (portal) => {
      page = await browser.newPage();
      await page.setContent(accessoryMultiSelectBuilder(portal));
      await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
      const outcome = await page.evaluate(async () => {
        const w = window as unknown as Record<string, any>;
        const run = w
          .capture({
            items: [{ name: "catalog/section/multi-static-select@open", payload: {} }],
            snap: w.snap,
            adapter: w.adapter,
            settle: 0,
          })
          .then(() => w.log.join(", "));
        const asked = new Promise<string>((resolve) => {
          const poll = setInterval(() => {
            if (w.sbkCaptureWaiting) {
              clearInterval(poll);
              resolve(`asked a person: ${JSON.stringify(w.sbkCaptureWaiting)}`);
            }
          }, 50);
        });
        return Promise.race([run, asked]);
      });
      expect(outcome).toBe("snap dialog");
    },
  );
});

/**
 * A Builder that still marks an earlier item's keyboard focus: Slack keeps its `--focus-visible`
 * class on a link or button after the focus leaves, across payloads, until the page reloads
 * (rich-text-date/mixed@mobile and timepicker@mobile were captured so after their @focus items).
 */
const FOCUS_MARKED_BUILDER = `<!doctype html><html class="sk-client-theme--light"><body>
  <div class="p-bkb_preview__message" style="width:512px"></div>
  <script>
    window.adapter = {
      load: async () => {
        document.querySelector(".p-bkb_preview__message").innerHTML =
          '<a class="c-link c-link--focus-visible" href="https://example.com">Jan 1</a>';
      },
      theme: () => "light",
      setTheme: async () => {},
      previewSize: () => "desktop",
      setPreviewSize: async () => {},
    };
    window.snap = async () => document.querySelector(".p-bkb_preview__message").innerHTML;
  </script>
</body></html>`;

async function captureMarked(name: string): Promise<string> {
  page = await browser.newPage();
  await page.setContent(FOCUS_MARKED_BUILDER);
  await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
  return page.evaluate(async (item) => {
    const w = window as unknown as Record<string, any>;
    return w
      .capture({
        items: [{ name: item, payload: {} }],
        snap: w.snap,
        adapter: w.adapter,
        settle: 0,
      })
      .then(
        () => "captured",
        (e: Error) => String(e),
      );
  }, name);
}

describe("capture.js against a preview that still marks an earlier item's keyboard focus", () => {
  it("refuses a rest capture, asking for the reload that clears it", async () => {
    expect(await captureMarked("extra/fidelity/rich-text-date/mixed@dark")).toMatch(
      /mixed@dark: the preview still marks an earlier item's keyboard focus \(c-link--focus-visible\); reload the Builder and resume/,
    );
  });
});

describe("capture.js while the preview animates", () => {
  // Slack's sparkle: its color pulses between two grays, each half eased on its own.
  const ANIMATED = `<!doctype html><style>
    @keyframes pulse { 0%, 100% { color: rgb(181, 181, 186) } 50% { color: rgb(94, 93, 96) } }
    @keyframes turn { to { rotate: 360deg } }
    @keyframes enter { from { opacity: 0 } }
    #sparkle { animation: pulse 2.4s ease-in-out infinite }
    #spinner::before { content: ""; animation: turn 1.2s linear 0.5s infinite }
    #entered { animation: enter 60s linear -30s both }
    #late { animation: enter 2s linear -1.3s infinite }
    #swing { animation: enter 2s linear -1.3s infinite alternate }
  </style><div class="p-bkb_preview__message"><i id="sparkle"></i><i id="spinner"></i><i id="entered"></i><i id="late"></i><i id="swing"></i></div>`;

  it("freezes what loops a quarter through its cycle, so every capture gets the same values", async () => {
    page = await browser.newPage();
    await page.setContent(ANIMATED);
    await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
    const { taken, after } = await page.evaluate(async () => {
      const w = window as unknown as { capture: (o: unknown) => Promise<unknown> };
      const style = (id: string, pseudo?: string) =>
        getComputedStyle(document.getElementById(id)!, pseudo);
      const taken: string[] = [];
      const adapter = {
        load: async () => {},
        theme: () => "light",
        setTheme: async () => {},
        previewSize: () => "desktop",
        setPreviewSize: async () => {},
      };
      const snap = async () => {
        // A snapshot takes a while; what loops has to stand still all through it.
        await new Promise((r) => setTimeout(r, 200));
        taken.push(
          `${style("sparkle").color} ${style("spinner", "::before").rotate} ` +
            `${style("late").opacity} ${style("swing").opacity}`,
        );
        return "<html></html>";
      };
      for (const wait of [0, 330]) {
        await new Promise((r) => setTimeout(r, wait));
        await w.capture({ items: [{ name: "x/y", payload: {} }], snap, adapter, settle: 0 });
      }
      const after = document.getAnimations().map((a) => a.playState);
      return { taken, after };
    });
    const held = "rgb(138, 137, 141) 90deg 0.25 0.25";
    expect(taken).toEqual([held, held]);
    expect(after).toEqual(["running", "running", "running", "running", "running"]);
  });

  // Slack pauses some of its loops, by a style or by a call. Once a script has called pause() or
  // play() on a CSS animation, the page's own animation-play-state no longer reaches it.
  it.each(["after the capture", "while the snapshot is taken"])(
    "lets the page pause a loop %s, and run it again",
    async (when) => {
      page = await browser.newPage();
      await page.setContent(
        `${ANIMATED}<style>.still, .still::before { animation-play-state: paused !important }</style>`,
      );
      await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
      const states = await page.evaluate(async (during) => {
        const w = window as unknown as { capture: (o: unknown) => Promise<unknown> };
        const loops = ["sparkle", "spinner"].map((id) => document.getElementById(id)!);
        const pause = (on: boolean) => loops.forEach((el) => el.classList.toggle("still", on));
        const read = () =>
          loops.map((el) =>
            el
              .getAnimations({ subtree: true })
              .map((a) => a.playState)
              .join(),
          );
        await w.capture({
          items: [{ name: "x/y", payload: {} }],
          settle: 0,
          adapter: {
            load: async () => {},
            theme: () => "light",
            setTheme: async () => {},
            previewSize: () => "desktop",
            setPreviewSize: async () => {},
          },
          snap: async () => {
            if (during) pause(true);
            return "<html></html>";
          },
        });
        pause(true);
        const paused = read();
        pause(false);
        return { paused, resumed: read() };
      }, when === "while the snapshot is taken");
      expect(states).toEqual({
        paused: ["paused", "paused"],
        resumed: ["running", "running"],
      });
    },
  );

  it("leaves a loop the page has paused where it was", async () => {
    page = await browser.newPage();
    await page.setContent(`${ANIMATED}<style>#late { animation-play-state: paused }</style>`);
    await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
    const seen = await page.evaluate(async () => {
      const w = window as unknown as { capture: (o: unknown) => Promise<unknown> };
      const read = () => {
        const [a] = document.getElementById("late")!.getAnimations();
        return [a!.playState, a!.currentTime, a!.playbackRate];
      };
      const before = read();
      let held = "";
      await w.capture({
        items: [{ name: "x/y", payload: {} }],
        settle: 0,
        adapter: {
          load: async () => {},
          theme: () => "light",
          setTheme: async () => {},
          previewSize: () => "desktop",
          setPreviewSize: async () => {},
        },
        snap: async () => {
          held = getComputedStyle(document.getElementById("late")!).opacity;
          return "<html></html>";
        },
      });
      return { before, held, after: read() };
    });
    expect(seen).toEqual({ before: ["paused", 0, 1], held: "0.25", after: ["paused", 0, 1] });
  });

  it("captures a page with a loop that follows its scroll position, and leaves the others running", async () => {
    page = await browser.newPage();
    await page.setContent(
      `${ANIMATED}<style>#scrolled { animation: turn auto linear infinite; animation-timeline: scroll() }</style>
      <div id="scrolled"></div><div style="height:3000px"></div>`,
    );
    await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
    const states = await page.evaluate(async () => {
      const w = window as unknown as { capture: (o: unknown) => Promise<unknown> };
      await w.capture({
        items: [{ name: "x/y", payload: {} }],
        settle: 0,
        adapter: {
          load: async () => {},
          theme: () => "light",
          setTheme: async () => {},
          previewSize: () => "desktop",
          setPreviewSize: async () => {},
        },
        snap: async () => "<html></html>",
      });
      return document.getAnimations().map((a) => a.playState);
    });
    expect(states).toEqual(Array(6).fill("running"));
  });

  // Its cycle has no length, so it ends as it starts, however often it repeats: nothing to hold.
  it("captures a page with a loop of no length and a negative delay, and leaves that loop as it was", async () => {
    page = await browser.newPage();
    await page.setContent(
      `${ANIMATED}<style>#instant { animation: enter 0s linear -1s infinite both }</style><i id="instant"></i>`,
    );
    await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
    const { before, during, after } = await page.evaluate(async () => {
      const w = window as unknown as { capture: (o: unknown) => Promise<unknown> };
      const instant = () => {
        const [a] = document.getElementById("instant")!.getAnimations();
        return `${a!.playState} at ${a!.currentTime}`;
      };
      const before = instant();
      let during = "";
      await w.capture({
        items: [{ name: "x/y", payload: {} }],
        settle: 0,
        adapter: {
          load: async () => {},
          theme: () => "light",
          setTheme: async () => {},
          previewSize: () => "desktop",
          setPreviewSize: async () => {},
        },
        snap: async () => {
          during = instant();
          return "<html></html>";
        },
      });
      return { before, during, after: instant() };
    });
    expect(before).toMatch(/^finished/);
    expect([during, after]).toEqual([before, before]);
  });

  it("leaves an animation that ends where it is", async () => {
    page = await browser.newPage();
    await page.setContent(ANIMATED);
    await page.addScriptTag({ content: `window.capture = ${CAPTURE};` });
    const opacity = await page.evaluate(async () => {
      const w = window as unknown as { capture: (o: unknown) => Promise<unknown> };
      let seen = "";
      await w.capture({
        items: [{ name: "x/y", payload: {} }],
        settle: 0,
        adapter: {
          load: async () => {},
          theme: () => "light",
          setTheme: async () => {},
          previewSize: () => "desktop",
          setPreviewSize: async () => {},
        },
        snap: async () => {
          seen = getComputedStyle(document.getElementById("entered")!).opacity;
          return "<html></html>";
        },
      });
      return Number(seen);
    });
    expect(opacity).toBeGreaterThan(0.45);
  });
});

describe("capture.js with a snapshot that misses Slack's fonts", () => {
  it.each([
    ["none", [], "400, 700, 900"],
    ["only some", [400, 900], "700"],
  ] as const)(
    "stops with %s of them, asking for a reload, and saves nothing",
    async (_, weights, missing) => {
      const { error } = await runReal(
        [{ name: "extra/section/a", payload: { blocks: [{ type: "section", text: "a" }] } }],
        `Object.assign(window, { weights: ${JSON.stringify(weights)} })`,
      );
      expect(error).toBe(
        `Error: extra/section/a: the snapshot misses Slack-Lato in weight ${missing}; reload the Builder and resume`,
      );
      const kept = await page.evaluate(() =>
        Object.keys(
          (window as unknown as { sbkCaptureOutput: { references: object } }).sbkCaptureOutput
            .references,
        ),
      );
      expect(kept).toEqual([]);
    },
  );
});
