import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Message, type SlackMessageLike } from "./Message";

afterEach(cleanup);

const mrkdwn = (text: string) => ({ type: "mrkdwn", text });
const section = (text: object, more: object = {}) => ({ type: "section", text, ...more });
const message = (...blocks: object[]) => (
  <Message
    ts={43_200}
    timeZone="UTC"
    message={{ attachments: [{ blocks }] } as unknown as SlackMessageLike}
  />
);
/** The text a reader sees in the first section, without what is hidden and without the button. */
const seen = (selector = ".sbk-section__text") => {
  const text = document.querySelector(selector)!.cloneNode(true) as HTMLElement;
  for (const el of text.querySelectorAll("[hidden], button")) el.remove();
  for (const br of text.querySelectorAll("br")) br.replaceWith("\n");
  return text.textContent;
};
const button = () => screen.queryByRole("button")?.textContent;
const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `Line ${i + 1}`).join("\n");
/** As many characters as asked, without a space. */
const letters = (count: number) => "abcdefghij".repeat(Math.ceil(count / 10)).slice(0, count);

describe("long text of a section in an attachment", () => {
  it("shows 300 characters, and all of it after a press on Show more", () => {
    render(message(section(mrkdwn(letters(320)))));
    expect(seen()).toBe(`${letters(300)}…`);

    const more = screen.getByRole("button", { name: "Show more" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    more.focus();
    fireEvent.click(more);
    expect(seen()).toBe(letters(320));
    expect(button()).toBe("Show less");
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(more);

    fireEvent.click(more);
    expect(seen()).toBe(`${letters(300)}…`);
  });

  it.each([
    ["299 characters whole, without a button", mrkdwn(letters(299)), letters(299), undefined],
    ["300 characters whole, with a button", mrkdwn(letters(300)), letters(300), "Show more"],
    [
      "no space before the dots",
      mrkdwn(`${letters(299)} and more`),
      `${letters(299)}…`,
      "Show more",
    ],
    ["five lines whole", mrkdwn(lines(5)), lines(5), undefined],
    ["five lines of six, without dots", mrkdwn(lines(6)), `${lines(5)}\n`, "Show more"],
    [
      "300 characters of a text with four lines",
      mrkdwn(`${letters(99)}\n${letters(99)}\n${letters(99)}\n${letters(99)}`),
      `${letters(99)}\n${letters(99)}\n${letters(99)}\nabc…`,
      "Show more",
    ],
    [
      "300 characters of plain text",
      { type: "plain_text", text: letters(320) },
      `${letters(300)}…`,
      "Show more",
    ],
    [
      "five lines of plain text",
      { type: "plain_text", text: lines(6) },
      `${lines(5)}\n`,
      "Show more",
    ],
    [
      "six lines of plain text, of which the first is empty, whole",
      { type: "plain_text", text: `\n${lines(5)}\n` },
      lines(5),
      undefined,
    ],
    [
      "characters written as an entity as one each",
      mrkdwn("&amp;".repeat(299)),
      "&".repeat(299),
      undefined,
    ],
  ])("shows %s", (_, text, expected, name) => {
    render(message(section(text)));
    expect(seen()).toBe(expected);
    expect(button()).toBe(name);
  });

  it("doesn't count what formatting adds, and keeps it up to the cut", () => {
    render(message(section(mrkdwn(`${letters(290)} *${letters(20)}* after`))));
    expect(seen()).toBe(`${letters(290)} abcdefghi…`);
    expect(seen(".sbk-section__text b")).toBe("abcdefghi…");
  });

  it("cuts a link's label and keeps the link", () => {
    render(message(section(mrkdwn(`${letters(290)} <https://example.com/a|${letters(20)}>`))));
    expect(seen(".sbk-section__text a")).toBe("abcdefghi…");
    expect(document.querySelector(".sbk-section__text a")!.getAttribute("href")).toBe(
      "https://example.com/a",
    );
  });

  it("cuts an address without a label", () => {
    render(message(section(mrkdwn(`${letters(289)} https://example.com/a/long/path`))));
    expect(seen(".sbk-section__text a")).toBe("https://ex…");
  });

  it.each([
    ["a code block", `\`\`\`${lines(8)}\`\`\``, "pre"],
    ["a quote", lines(8).replace(/^/gm, "> "), "blockquote"],
  ])("shows five lines of %s", (_, text, selector) => {
    render(message(section(mrkdwn(text))));
    expect(seen(`.sbk-section__text ${selector}`)).toBe(`${lines(5)}\n`);
    expect(button()).toBe("Show more");
  });

  it("counts an emoji as one character, and never cuts one in two", () => {
    const { rerender } = render(message(section(mrkdwn(":tada: ".repeat(100).trim()))));
    expect(button()).toBeUndefined();

    rerender(message(section(mrkdwn(`${letters(298)}👩‍💻👩‍💻👩‍💻`))));
    const shown = [...document.querySelectorAll(".sbk-section__text img")].filter(
      (img) => !img.closest("[hidden]"),
    );
    expect(shown).toHaveLength(2);
    expect(seen()).toBe(`${letters(298)}…`);
  });

  it("cuts each field by itself", () => {
    const fields = [mrkdwn(letters(320)), mrkdwn("Short"), mrkdwn(lines(6))];
    render(message({ type: "section", fields }));
    expect(seen(".sbk-section__field:nth-child(1)")).toBe(`${letters(300)}…`);
    expect(seen(".sbk-section__field:nth-child(3)")).toBe(`${lines(5)}\n`);

    fireEvent.click(screen.getAllByRole("button", { name: "Show more" })[0]!);
    expect(seen(".sbk-section__field:nth-child(1)")).toBe(letters(320));
    expect(seen(".sbk-section__field:nth-child(3)")).toBe(`${lines(5)}\n`);
  });

  it.each(["mrkdwn", "plain_text"])("counts empty lines of %s with the line above them", (type) => {
    const blank = (count: number) => lines(count).replaceAll("\n", "\n\n");
    const { rerender } = render(message(section({ type, text: blank(5) })));
    expect(button()).toBeUndefined();
    rerender(message(section({ type, text: blank(6).replaceAll("\n", "\r\n") })));
    expect(button()).toBe("Show more");
    expect(seen()).toContain("Line 5");
    expect(seen()).not.toContain("Line 6");
  });

  it.each(["mrkdwn", "plain_text"])("doesn't count empty lines at the start of %s", (type) => {
    render(message(section({ type, text: `\n\n${lines(5)}` })));
    expect(seen()).toContain(lines(5));
    expect(button()).toBeUndefined();
  });

  it.each([
    ["a quote", lines(5).replace(/^/gm, "> ")],
    ["a code block", `\`\`\`${lines(5)}\`\`\``],
  ])("has no button for empty lines after %s of five lines", (_, block) => {
    render(message(section(mrkdwn(`${block}\n\n\n`))));
    expect(seen()).toContain("Line 5");
    expect(button()).toBeUndefined();
  });

  it.each([
    ["a mention", "<@U0123456789> did it"],
    ["bold text", "*and more*"],
    ["a link", "<https://example.com|and more>"],
  ])("leaves no space between the text and the dots in front of %s", (_, next) => {
    render(message(section(mrkdwn(`${letters(299)} ${next}`))));
    expect(seen()).toBe(`${letters(299)}…`);
  });

  it("counts a mention as the name it shows, and never cuts it in two", () => {
    const text = (before: number) => section(mrkdwn(`${letters(before)} <@U0123456789> after`));
    const { rerender } = render(message(text(287)));
    // 287 letters, a space and the 12 characters of "@U0123456789".
    expect(seen()).toBe(`${letters(287)} @U0123456789…`);
    rerender(message(text(288)));
    expect(seen()).toBe(`${letters(288)}…`);
  });

  it("counts a date as its fallback text", () => {
    const date = `<!date^1392734382^{date_long}|${"f".repeat(20)}>`;
    const { rerender } = render(message(section(mrkdwn(`${letters(278)} ${date}`))));
    expect(button()).toBeUndefined();
    rerender(message(section(mrkdwn(`${letters(280)} ${date}`))));
    expect(seen()).toBe(`${letters(280)}…`);
  });

  it.each([
    ["a quote", "> Quoted", "blockquote"],
    ["a code block", "```Code```", "pre"],
  ])("starts and ends a line with %s", (_, block, selector) => {
    // Four lines, the block as the fifth, and one more.
    render(message(section(mrkdwn(`${lines(4)}\n${block}\nLine 6`))));
    expect(seen(`.sbk-section__text ${selector}`)).toMatch(/^(Quoted|Code)$/);
    expect(seen()).not.toContain("Line 6");
    cleanup();
    // The block right after a text on the same line stands on the next one.
    render(message(section(mrkdwn(`${lines(5)} \`\`\`Code\`\`\``))));
    expect(seen()).not.toContain("Code");
    expect(button()).toBe("Show more");
  });

  it("counts only the characters of plain text without emoji, whose line breaks are spaces", () => {
    render(message(section({ type: "plain_text", emoji: false, text: lines(8) })));
    expect(button()).toBeUndefined();
    cleanup();
    render(message(section({ type: "plain_text", emoji: false, text: letters(320) })));
    expect(seen()).toBe(`${letters(300)}…`);
  });

  it("shows all of a text with expand", () => {
    render(message(section(mrkdwn(lines(8)), { expand: true })));
    expect(seen()).toBe(lines(8));
    expect(button()).toBeUndefined();
  });

  it("leaves a context block, and the blocks of the message itself, alone", () => {
    render(message({ type: "context", elements: [mrkdwn(letters(320))] }));
    expect(seen(".sbk-context")).toBe(letters(320));
    cleanup();
    render(
      <Message ts={43_200} timeZone="UTC" blocks={[section(mrkdwn(letters(320)))] as never} />,
    );
    expect(seen()).toBe(letters(320));
    expect(button()).toBeUndefined();
  });

  it("holds all of the text in a server's HTML, and hydrates without an error", async () => {
    const element = message(section(mrkdwn(`${letters(299)} *${letters(20)}* the end`)));
    const host = document.createElement("div");
    host.innerHTML = renderToString(element);
    expect(host.textContent).toContain("the end");
    const reported = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = await act(async () =>
      hydrateRoot(host, element, { onRecoverableError: (error) => console.error(error) }),
    );
    expect(reported).not.toHaveBeenCalled();
    reported.mockRestore();
    act(() => root.unmount());
  });
});
