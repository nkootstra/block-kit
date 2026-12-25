import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { trimBreaks } from "./lineBreaks";
import { Message } from "./Message";

afterEach(cleanup);

const plain = (text: string, emoji?: boolean) => ({ type: "plain_text", text, emoji });
const show = (block: object) => render(<Message blocks={[block] as never} />).container;

/**
 * The lines a reader sees in the element `selector` finds: a `<br>` starts one, a line break left in
 * the text is a space, and `[gap]` is a blank one.
 */
function linesOf(container: ParentNode, selector: string): string[] {
  const copy = container.querySelector(selector)!.cloneNode(true) as HTMLElement;
  copy.innerHTML = copy.innerHTML.replaceAll("\n", " ");
  for (const br of copy.querySelectorAll("br")) br.replaceWith("\n");
  for (const gap of copy.querySelectorAll(".sbk-rich-text__br")) gap.replaceWith("\n[gap]\n");
  return copy.textContent!.split("\n");
}

// extra/fidelity/text-object/plain-line-breaks, extra/actions/plain-line-breaks,
// extra/modal/plain-line-breaks
describe("a line break in plain text", () => {
  it("starts a new line in a section field", () => {
    const container = show({ type: "section", fields: [plain("One\nTwo")] });
    expect(linesOf(container, ".sbk-section__field")).toEqual(["One", "Two"]);
  });

  it("leaves a small gap for a blank line", () => {
    const container = show({ type: "section", fields: [plain("One\n\nThree")] });
    expect(linesOf(container, ".sbk-section__field")).toEqual(["One", "[gap]", "Three"]);
  });

  // extra/fidelity/text-object/plain-line-breaks-more
  it("leaves one gap more for each blank line", () => {
    const container = show({ type: "section", fields: [plain("One\n\n\nFour")] });
    expect(container.querySelectorAll(".sbk-section__field .sbk-rich-text__br")).toHaveLength(2);
  });

  it.each(["\nOne", "\n\nOne", "One\n", "One\n\n", "\r\nOne\r\n"])(
    "is left out at the start and the end: %j",
    (text) => {
      const container = show({ type: "section", fields: [plain(text)] });
      expect(linesOf(container, ".sbk-section__field")).toEqual(["One"]);
    },
  );

  // A pattern that looks for the end from every line break takes minutes for this one.
  it("takes no time to trim a text with very many line breaks in it", () => {
    const text = `One${"\n".repeat(400_000)}Two`;
    const start = performance.now();
    expect(trimBreaks(`\n${text}\r\n`)).toBe(text);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  // Counted instead of timed: how long it takes depends on the machine.
  it("draws one element for each of many blank lines, and one more for all of them", () => {
    const container = show({ type: "section", text: plain(`One${"\n".repeat(20_000)}Two`) });
    const text = container.querySelector(".sbk-section__text .sbk-plain-text")!;
    expect(text.querySelectorAll(".sbk-rich-text__br")).toHaveLength(19_999);
    expect(text.querySelectorAll("*")).toHaveLength(20_000);
  });

  it("reads Windows line breaks the same way", () => {
    const container = show({ type: "section", fields: [plain("One\r\nTwo\r\n\r\nThree")] });
    expect(linesOf(container, ".sbk-section__field")).toEqual(["One", "Two", "[gap]", "Three"]);
  });

  it("stays a space with emoji: false", () => {
    const container = show({ type: "section", fields: [plain("One :tada:\nTwo", false)] });
    expect(container.querySelector(".sbk-section__field br")).toBeNull();
  });

  it("starts a new line next to an emoji", () => {
    const container = show({ type: "section", fields: [plain("One :tada:\nTwo")] });
    expect(container.querySelector(".sbk-section__field .sbk-emoji")).not.toBeNull();
    expect(container.querySelectorAll(".sbk-section__field br")).toHaveLength(1);
  });

  it("starts a new line in a button and in its confirm dialog's text, not in the dialog's title and buttons", () => {
    const confirm = {
      title: plain("Title one\nTitle two"),
      text: plain("Text one\nText two"),
      confirm: plain("Yes one\nYes two"),
      deny: plain("No one\nNo two"),
    };
    const button = { type: "button", action_id: "b", text: plain("Go\nnow"), confirm };
    const container = show({ type: "actions", elements: [button] });
    expect(linesOf(container, ".sbk-button")).toEqual(["Go", "now"]);
    fireEvent.click(container.querySelector(".sbk-button")!);
    const dialog = screen.getByRole("alertdialog");
    expect(linesOf(dialog, ".sbk-confirm__text")).toEqual(["Text one", "Text two"]);
    expect(dialog.querySelectorAll("br")).toHaveLength(1);
  });

  // extra/fidelity/card/line-breaks
  it("starts a new line in a card's title, subtitle, body and subtext", () => {
    const text = plain("One\nTwo");
    const container = show({
      type: "card",
      title: text,
      subtitle: text,
      body: text,
      subtext: text,
    });
    for (const part of ["title", "subtitle", "body", "subtext"])
      expect(linesOf(container, `.sbk-card__${part}`)).toEqual(["One", "Two"]);
  });

  // extra/fidelity/video/line-breaks
  it.each([undefined, "https://example.com/watch"])(
    "starts a new line in a video's title and description, not in its author (title_url: %s)",
    (title_url) => {
      const container = show({
        type: "video",
        title: plain("Title one\nTitle two"),
        title_url,
        description: plain("One\nTwo"),
        author_name: "Author one\nAuthor two",
        alt_text: "A video",
        video_url: "https://example.com/embed",
        thumbnail_url: "https://example.com/thumbnail.png",
      });
      expect(linesOf(container, ".sbk-video__title .sbk-plain-text")).toEqual([
        "Title one",
        "Title two",
      ]);
      expect(linesOf(container, ".sbk-video__description")).toEqual(["One", "Two"]);
      expect(container.querySelectorAll("br")).toHaveLength(2);
    },
  );

  // extra/fidelity/container/line-breaks
  it("stays a space in a container's title and subtitle", () => {
    const container = show({
      type: "container",
      title: plain("Title one\nTitle two"),
      subtitle: plain("Subtitle one\nSubtitle two"),
      child_blocks: [{ type: "divider" }],
    });
    expect(container.textContent).toContain("Title one\nTitle two");
    expect(container.textContent).toContain("Subtitle one\nSubtitle two");
    expect(container.querySelector("br")).toBeNull();
  });

  it("starts a new line in an option group's label", () => {
    const group = {
      label: plain("One\nTwo"),
      options: [{ text: plain("Planning"), value: "planning" }],
    };
    const select = { type: "static_select", action_id: "s", option_groups: [group] };
    fireEvent.click(show({ type: "actions", elements: [select] }).querySelector("input")!);
    expect(linesOf(document, ".sbk-select__group-label")).toEqual(["One", "Two"]);
  });
});
