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
    ["a bare URL", section(URL_WITH_EMOJI)],
    ["a URL in angle brackets", section(`<${URL_WITH_EMOJI}>`)],
    ["a markdown URL", { type: "markdown", text: URL_WITH_EMOJI }],
    ["a markdown URL in angle brackets", { type: "markdown", text: `<${URL_WITH_EMOJI}>` }],
  ])("stay characters in %s without a label", (_, block) => {
    const container = draw(block);
    expect(emoji(container)).toEqual([]);
    const link = container.querySelector("a");
    expect(link?.textContent).toBe(URL_WITH_EMOJI);
    expect(link?.getAttribute("href")).toBe(URL_WITH_EMOJI);
  });

  it("stay characters in a bare www address, whose link adds http://", () => {
    for (const block of [
      section("www.example.com/✅"),
      { type: "markdown", text: "www.example.com/✅" },
    ]) {
      const container = draw(block);
      expect(emoji(container)).toEqual([]);
      expect(container.querySelector("a")?.textContent).toBe("www.example.com/✅");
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
