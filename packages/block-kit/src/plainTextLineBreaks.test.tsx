import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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
