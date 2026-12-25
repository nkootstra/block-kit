import type { AnyBlock } from "@slack/types";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Blocks } from "../Blocks";
import { BlockKitProvider } from "../context";
import { Modal } from "../surfaces/Modal";
import { readText } from "./readText";

afterEach(cleanup);

const draw = (...blocks: unknown[]) => render(<Blocks blocks={blocks as AnyBlock[]} />).container;
const emoji = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLImageElement>(".sbk-emoji__img"), (img) => img.alt);
const URL_WITH_EMOJI = "https://example.com/✅?q=🇳🇱";
const section = (text: string) => ({ type: "section", text: { type: "mrkdwn", text } });
const richText = (...elements: unknown[]) => ({
  type: "rich_text",
  elements: [{ type: "rich_text_section", elements }],
});

describe("emoji typed as characters", () => {
  // extra/fidelity/text-object/unicode-emoji
  it("are Slack's images, named by their shortcode, in the sizes Slack draws", () => {
    const container = draw(
      { type: "header", text: { type: "plain_text", text: "🚀 Release 4.2 is live" } },
      section("✅ Build passed\n⚠️ Two warnings\n👍🏽 Approved by the team"),
      { type: "context", elements: [{ type: "mrkdwn", text: "🕒 Finished in 4 minutes" }] },
      {
        type: "actions",
        elements: [
          { type: "button", action_id: "a", text: { type: "plain_text", text: "🎉 Celebrate" } },
          { type: "button", action_id: "b", text: { type: "plain_text", text: ":eyes: Look" } },
        ],
      },
    );
    const images = Array.from(
      container.querySelectorAll<HTMLImageElement>(".sbk-emoji__img"),
      (img) => [img.alt, img.src.replace(/.*\//, ""), img.style.width],
    );
    expect(images).toEqual([
      [":rocket:", "1f680.png", "22px"],
      [":white_check_mark:", "2705.png", "22px"],
      [":warning:", "26a0-fe0f.png", "22px"],
      [":+1::skin-tone-4:", "1f44d-1f3fd.png", "22px"],
      [":clock3:", "1f552.png", "16px"],
      [":tada:", "1f389.png", "16px"],
      [":eyes:", "1f440.png", "16px"],
    ]);
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  // extra/fidelity/text-object/bare-emoji
  it("are images without U+FE0F in a header, a section and a button, but not in rich text", () => {
    const text = "© ® ™ ❤ ⚠";
    const label = { type: "plain_text", text };
    const drawn = [":heart:", ":warning:"];
    expect(emoji(draw({ type: "header", text: label }))).toEqual(drawn);
    expect(emoji(draw(section(text)))).toEqual(drawn);
    expect(
      emoji(draw({ type: "actions", elements: [{ type: "button", action_id: "a", text: label }] })),
    ).toEqual(drawn);
    expect(emoji(draw(richText({ type: "text", text })))).toEqual([]);
  });

  // extra/fidelity/text-object/emoji-in-code and extra/fidelity/markdown/typed-emoji
  it.each([
    ["bold text", section("*🎉 done*")],
    ["italic text", section("_🎉 done_")],
    ["struck text", section("~🎉 done~")],
    ["a link's label", section("<https://example.com|🎉 done>")],
    ["a quote", section("> 🎉 done")],
    ["a markdown heading", { type: "markdown", text: "# 🎉 done" }],
    ["a markdown paragraph", { type: "markdown", text: "🎉 done" }],
    ["bold markdown", { type: "markdown", text: "**🎉 done**" }],
    ["a markdown list", { type: "markdown", text: "- 🎉 done" }],
    ["a markdown quote", { type: "markdown", text: "> 🎉 done" }],
  ])("are images in %s", (_, block) => {
    expect(emoji(draw(block))).toEqual([":tada:"]);
  });

  // extra/fidelity/text-object/emoji-sequences
  it("show two people's skin tones as text after the image, and read back as typed", () => {
    const container = draw(section("👩🏽‍🤝‍👨🏿 pair"));
    expect(emoji(container)).toEqual([":man_and_woman_holding_hands:"]);
    expect(container.textContent).toBe(":skin-tone-4-6: pair");
    expect(readText(container)).toBe("👩🏽‍🤝‍👨🏿 pair");
  });

  // A URL shown as it is, not as a label someone wrote for it.
  it.each([
    ["a bare URL", section(URL_WITH_EMOJI), URL_WITH_EMOJI],
    ["a URL in angle brackets", section(`<${URL_WITH_EMOJI}>`), URL_WITH_EMOJI],
    // Markdown shows these as a chip, with a short label.
    ["a markdown URL", { type: "markdown", text: URL_WITH_EMOJI }, "example.com/✅?q=🇳🇱"],
    [
      "a markdown URL in angle brackets",
      { type: "markdown", text: `<${URL_WITH_EMOJI}>` },
      "example.com/✅?q=🇳🇱",
    ],
  ])("stay characters in %s without a label", (_, block, label) => {
    const container = draw(block);
    expect(emoji(container)).toEqual([]);
    const link = container.querySelector("a");
    expect(link?.textContent).toBe(label);
    expect(link?.getAttribute("href")).toBe(URL_WITH_EMOJI);
  });

  it("stay characters in a bare www address, whose link adds http://", () => {
    for (const [block, label] of [
      [section("www.example.com/✅"), "www.example.com/✅"],
      [{ type: "markdown", text: "www.example.com/✅" }, "example.com/✅"],
    ] as const) {
      const container = draw(block);
      expect(emoji(container)).toEqual([]);
      expect(container.querySelector("a")?.textContent).toBe(label);
    }
  });

  // extra/rich-text/typed-emoji, extra/rich-text/only-typed-emoji, extra/fidelity/table/typed-emoji,
  // extra/fidelity/data-table/typed-emoji and extra/fidelity/markdown/typed-emoji
  it.each([
    ["rich text", richText({ type: "text", text: "🎉 done" })],
    ["bold rich text", richText({ type: "text", text: "🎉 done", style: { bold: true } })],
    ["a rich text link", richText({ type: "link", url: "https://example.com", text: "🎉 done" })],
    ["a table cell", { type: "table", rows: [[{ type: "raw_text", text: "🎉 done" }]] }],
    ["a rich table cell", { type: "table", rows: [[richText({ type: "text", text: "🎉 done" })]] }],
    [
      "a data table",
      {
        type: "data_table",
        caption: "Builds",
        rows: [[{ type: "raw_text", text: "Build" }], [{ type: "raw_text", text: "🎉 done" }]],
      },
    ],
    ["a markdown link", { type: "markdown", text: "[🎉 done](https://example.com)" }],
    ["a markdown table", { type: "markdown", text: "| a |\n| - |\n| 🎉 done |" }],
    ["a plan's title", { type: "plan", title: "🎉 done", tasks: [] }],
    ["a task's title", { type: "task_card", task_id: "t", title: "🎉 done", status: "complete" }],
  ])("stay characters in %s", (_, block) => {
    const container = draw(block);
    expect(emoji(container)).toEqual([]);
    expect(container.textContent).toContain("🎉 done");
  });

  it.each([
    ["inline code", section("`🎉 done`")],
    ["a code block", section("```🎉 done```")],
    [
      "a rich text code block",
      {
        type: "rich_text",
        elements: [
          { type: "rich_text_preformatted", elements: [{ type: "text", text: "🎉 done" }] },
        ],
      },
    ],
    ["a markdown code block", { type: "markdown", text: "```\n🎉 done\n```" }],
    ["markdown code", { type: "markdown", text: "`🎉 done`" }],
    ["rich text code", richText({ type: "text", text: "🎉 done", style: { code: true } })],
    [
      "plain text with emoji off",
      { type: "section", text: { type: "plain_text", text: "🎉 done", emoji: false } },
    ],
    [
      "a button with emoji off",
      {
        type: "actions",
        elements: [
          {
            type: "button",
            action_id: "a",
            text: { type: "plain_text", text: "🎉 done", emoji: false },
          },
        ],
      },
    ],
  ])("stay characters in %s", (_, block) => {
    const container = draw(block);
    expect(emoji(container)).toEqual([]);
    expect(container.textContent).toContain("🎉 done");
  });

  it("reach the app as they were typed when a button is pressed", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Blocks
          blocks={[
            {
              type: "actions",
              elements: [
                {
                  type: "button",
                  action_id: "a",
                  value: "🎉",
                  text: { type: "plain_text", text: "🎉 Celebrate" },
                },
              ],
            },
          ]}
        />
      </BlockKitProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Celebrate/ }));
    await waitFor(() => expect(onAction).toHaveBeenCalled());
    expect(onAction.mock.calls[0]?.[0]).toMatchObject({
      value: "🎉",
      text: { type: "plain_text", text: "🎉 Celebrate", emoji: true },
    });
  });

  it("stay in the value of a rich text input", () => {
    const onSubmit = vi.fn();
    render(
      <BlockKitProvider onSubmit={onSubmit}>
        <Modal
          view={
            {
              type: "modal",
              title: { type: "plain_text", text: "Note" },
              submit: { type: "plain_text", text: "Send" },
              blocks: [
                {
                  type: "input",
                  block_id: "b",
                  label: { type: "plain_text", text: "Note" },
                  element: {
                    type: "rich_text_input",
                    action_id: "a",
                    initial_value: richText({ type: "text", text: "🎉 done" }),
                  },
                },
              ],
            } as never
          }
        />
      </BlockKitProvider>,
    );
    const editor = screen.getByRole("textbox");
    expect(editor.textContent).toBe("🎉 done");
    fireEvent.input(editor);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(JSON.stringify(onSubmit.mock.calls)).toContain('"text":"🎉 done"');
  });

  it("read back as they were typed, and a shortcode as its shortcode", () => {
    expect(readText(draw(section("a👍🏽b :tada: ✅")))).toBe("a👍🏽b :tada: ✅");
  });
});

const plain = (text: string, extra = {}) => ({ type: "plain_text", text, ...extra });
const actions = (...elements: unknown[]) => ({ type: "actions", elements });
const input = (element: unknown, extra = {}) => ({
  type: "input",
  block_id: "b",
  label: plain("Stage"),
  element,
  ...extra,
});
const container = (extra = {}) => ({ type: "container", child_blocks: [], ...extra });
const OPTIONS = [
  { text: plain("🌱 Planning"), value: "planning", description: plain("Still open 🌱") },
];
/** Each emoji image's shortcode and width. */
const sizes = (root: ParentNode) =>
  Array.from(root.querySelectorAll<HTMLImageElement>(".sbk-emoji__img"), (img) => [
    img.alt,
    img.style.width,
  ]);

describe("emoji typed in the other places a payload has text", () => {
  // extra/modal/typed-emoji
  it("are images in a modal's title and buttons, and in an input's label and hint", () => {
    const view = {
      type: "modal",
      title: plain("🚀 Release"),
      submit: plain("🎉 Ship"),
      close: plain("❌ Cancel"),
      blocks: [
        input(
          { type: "plain_text_input", action_id: "a" },
          { label: plain("Stage 🌱"), hint: plain("Pick 👍") },
        ),
      ],
    };
    const { container: modal } = render(<Modal view={view as never} />);
    expect(sizes(modal)).toEqual([
      [":rocket:", "22px"],
      [":seedling:", "22px"],
      [":+1:", "22px"],
      [":x:", "22px"],
      [":tada:", "22px"],
    ]);
    expect(modal.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("stay characters in a modal's title and buttons with emoji off", () => {
    const off = { emoji: false };
    const view = {
      type: "modal",
      title: plain("🚀 :eyes:", off),
      submit: plain("🎉 Ship", off),
      close: plain("❌ Cancel", off),
      blocks: [],
    };
    const { container: modal } = render(<Modal view={view as never} />);
    expect(sizes(modal)).toEqual([]);
    expect(modal.textContent).toBe("🚀 :eyes:❌ Cancel🎉 Ship");
  });

  // extra/actions/typed-emoji@menu
  it("are 22px images in an overflow menu", () => {
    draw(
      actions({
        type: "overflow",
        action_id: "a",
        options: [{ text: plain("🔗 Share"), value: "s" }],
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    expect(sizes(screen.getByRole("menuitem", { name: "link emoji Share" }))).toEqual([
      [":link:", "22px"],
    ]);
  });

  // extra/fidelity/text-object/emoji-in-blocks
  it("are images the size of the text in a card's title and subtitle, and 22px in its body", () => {
    const card = draw({
      type: "card",
      title: plain("A 🚀"),
      subtitle: plain("B 🎉"),
      body: plain("C 🐱"),
    });
    expect(sizes(card)).toEqual([
      [":rocket:", "15px"],
      [":tada:", "13px"],
      [":cat:", "22px"],
    ]);
  });

  // extra/modal/typed-emoji
  it.each(["checkboxes", "radio_buttons"])("stay characters in the options of %s", (type) => {
    const root = draw(actions({ type, action_id: "a", options: OPTIONS }));
    expect(emoji(root)).toEqual([]);
    expect(root.textContent).toBe("🌱 PlanningStill open 🌱");
  });

  // extra/actions/typed-emoji@open; the multi-select's is inferred
  it.each(["static_select", "multi_static_select"])(
    "stay characters in the options of a %s",
    (type) => {
      draw(actions({ type, action_id: "a", options: OPTIONS }));
      fireEvent.click(screen.getByRole("combobox"));
      const option = screen.getByRole("option");
      expect(emoji(option)).toEqual([]);
      // The row a list opens on can have an "Enter" key after its text.
      expect(option.textContent).toMatch(/^🌱 PlanningStill open 🌱(Enter)?$/u);
    },
  );

  it("leave a shortcode in an option an image, as before", () => {
    const options = [{ text: plain(":tada: 🌱"), value: "a" }];
    const root = draw(actions({ type: "checkboxes", action_id: "a", options }));
    expect(emoji(root)).toEqual([":tada:"]);
    expect(root.textContent).toBe(" 🌱");
  });

  // extra/actions/typed-emoji@open
  it("stay characters in a select's placeholder, whose field and list are named by the shortcode", () => {
    draw(
      actions({
        type: "static_select",
        action_id: "a",
        placeholder: plain("Pick a stage 🌱"),
        options: OPTIONS,
      }),
    );
    const field = screen.getByRole("combobox", { name: "Pick a stage :seedling:" });
    expect(field.getAttribute("placeholder")).toBe("Pick a stage 🌱");
    fireEvent.click(field);
    expect(screen.getByRole("listbox", { name: "Pick a stage :seedling:" })).toBeTruthy();
  });

  // extra/modal/typed-emoji
  it("are shortcodes in the placeholder of a text field", () => {
    draw(
      input({ type: "plain_text_input", action_id: "a", placeholder: plain("Write a note 📝") }),
    );
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe("Write a note :memo:");
  });

  // extra/actions/typed-emoji@asks
  it("are shortcodes as text in a confirm dialog's title and buttons, and images in its text", () => {
    draw(
      actions({
        type: "button",
        action_id: "a",
        text: plain("Delete"),
        confirm: {
          title: plain("⚠️ Delete it?"),
          text: plain("For good ⚠️"),
          confirm: plain("🗑️ Yes"),
          deny: plain("👍🏽 Keep it"),
        },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = screen.getByRole("alertdialog", { name: ":warning: Delete it?" });
    expect(screen.getByRole("heading", { name: ":warning: Delete it?" })).toBeTruthy();
    // One text each, so a query by text finds it.
    expect(screen.getByText(":warning: Delete it?")).toBeTruthy();
    expect(screen.getByText(":wastebasket: Yes")).toBeTruthy();
    expect(readText(dialog)).toContain("⚠️ Delete it?");
    expect(screen.getByRole("button", { name: ":wastebasket: Yes" })).toBeTruthy();
    expect(screen.getByRole("button", { name: ":+1::skin-tone-4: Keep it" })).toBeTruthy();
    expect(sizes(dialog)).toEqual([[":warning:", "22px"]]);
  });

  // extra/fidelity/text-object/emoji-in-blocks
  it("are shortcodes in a container's title, which names it, and stay characters in its subtitle", () => {
    const root = draw(
      container({
        title: plain("A 🚀 title"),
        subtitle: { type: "mrkdwn", text: "*Its* subtitle 🚀" },
      }),
    );
    expect(screen.getByRole("group", { name: "A :rocket: title" })).toBeTruthy();
    expect(screen.getByText("A :rocket: title")).toBeTruthy();
    expect(emoji(root)).toEqual([]);
    expect(root.textContent).toBe("A :rocket: titleIts subtitle 🚀");
  });

  it("show a shortcode written in a container's title the same way", () => {
    const root = draw(container({ title: plain(":rocket: title") }));
    expect(emoji(root)).toEqual([]);
    expect(root.textContent).toBe(":rocket: title");
  });

  // Inferred: no recording has one of these.
  it("stay characters where shortcodes are shown, with emoji off or without a shortcode we know", () => {
    const placeholderOf = (placeholder: unknown) => {
      cleanup();
      draw(input({ type: "plain_text_input", action_id: "a", placeholder }));
      return screen.getByRole("textbox").getAttribute("placeholder");
    };
    expect(placeholderOf(plain("Note 📝", { emoji: false }))).toBe("Note 📝");
    // U+1FAEA, new in Unicode 17.
    expect(placeholderOf(plain("Note 🫪 ©"))).toBe("Note 🫪 ©");
  });

  it("show the shortcode, not the image, of a custom emoji with a standard one's name", () => {
    const { container: root } = render(
      <BlockKitProvider emoji={{ custom: { rocket: "https://example.com/r.png" } }}>
        <Blocks blocks={[container({ title: plain("🚀 title") })] as unknown as AnyBlock[]} />
      </BlockKitProvider>,
    );
    expect(emoji(root)).toEqual([]);
    expect(root.textContent).toBe(":rocket: title");
  });

  it("read back as they were typed where their shortcode is shown", () => {
    expect(readText(draw(container({ title: plain("A 🚀 title 👍🏽") })))).toBe("A 🚀 title 👍🏽");
  });
});

describe("a custom alias to a standard emoji", () => {
  const custom = { shipit: "alias:rocket" };
  const label = { type: "plain_text", text: "Go :shipit:" };
  const button = (extra: object = {}) => ({
    type: "actions",
    elements: [{ type: "button", action_id: "a", text: label, ...extra }],
  });
  const options = [{ text: label, value: "a" }];
  const open = (role: string) => () => fireEvent.click(screen.getByRole(role));

  it.each<[string, unknown, (() => void)?]>([
    ["mrkdwn text", section("Go :shipit:")],
    ["plain text", { type: "header", text: label }],
    ["a markdown block", { type: "markdown", text: "Go :shipit:" }],
    ["rich text", richText({ type: "emoji", name: "shipit" })],
    ["a context block", { type: "context", elements: [label] }],
    ["a button", button()],
    [
      "a table",
      {
        type: "table",
        rows: [[{ type: "raw_text", text: "Go" }, richText({ type: "emoji", name: "shipit" })]],
      },
    ],
    [
      "an overflow menu",
      { type: "actions", elements: [{ type: "overflow", action_id: "a", options }] },
      open("button"),
    ],
    [
      "a select's options",
      { type: "actions", elements: [{ type: "static_select", action_id: "a", options }] },
      open("combobox"),
    ],
  ])("is that emoji's image in %s", (_place, block, act) => {
    render(
      <BlockKitProvider emoji={{ custom }}>
        <Blocks blocks={[block] as AnyBlock[]} />
      </BlockKitProvider>,
    );
    act?.();
    const images = screen.getAllByAltText<HTMLImageElement>(":shipit:");
    expect(images.map((img) => img.src.replace(/.*\//, ""))).toEqual(["1f680.png"]);
  });
});

/** The pieces of text the browser lays out, one string per text node. */
const pieces = (container: HTMLElement) => {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const found: string[] = [];
  while (walker.nextNode()) found.push((walker.currentNode as Text).data);
  return found;
};

describe("a shortcode that isn't an emoji", () => {
  const LINE = "Go :Nope::skin-tone-3: today";
  const label = { type: "plain_text", text: LINE };

  it.each<[string, unknown]>([
    ["a header", { type: "header", text: label }],
    ["a button", { type: "actions", elements: [{ type: "button", action_id: "a", text: label }] }],
    ["mrkdwn", section(LINE)],
    ["a markdown block", { type: "markdown", text: LINE }],
  ])("is one piece with the text around it, as typed, in %s", (_, block) => {
    expect(pieces(draw(block))).toEqual([LINE]);
  });

  it("leaves the emoji next to it an image, custom ones too", () => {
    const { container } = render(
      <BlockKitProvider emoji={{ custom: { parrot: "https://example.com/parrot.gif" } }}>
        <Blocks blocks={[section("a :nope: :parrot: b :nope: 🎉")] as AnyBlock[]} />
      </BlockKitProvider>,
    );
    expect(pieces(container)).toEqual(["a :nope: ", " b :nope: "]);
    expect(emoji(container)).toEqual([":parrot:", ":tada:"]);
  });
});

// extra/fidelity/markdown/short-links
it("an address that stays text in a markdown block is one piece with the text around it", () => {
  const text = "User: https://ada@example.com/docs and on";
  expect(pieces(draw({ type: "markdown", text }))).toEqual([text]);
});

it.each([
  "https://ada:key:@example.com/x",
  "https://ada@example.com/:tada:",
  "https://ada@example.com/✅",
])("an address that stays text in a markdown block keeps its emoji as typed: %s", (address) => {
  const container = draw({ type: "markdown", text: `User: ${address} and on` });
  expect(container.textContent).toBe(`User: ${address} and on`);
  expect(emoji(container)).toEqual([]);
});
