import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Message } from "./Message";

afterEach(cleanup);

/**
 * What stands where in a section's text: `/` is a line break, `~` a gap for an empty line, and a
 * quote or a code block is in brackets.
 */
function drawn(text: string): string {
  const block = { type: "section", text: { type: "mrkdwn", text } };
  const { container } = render(<Message blocks={[block] as never} />);
  return marked(container.querySelector(".sbk-mrkdwn")!);
}

function marked(element: Element): string {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const br of copy.querySelectorAll("br")) br.replaceWith("/");
  for (const gap of copy.querySelectorAll(".sbk-rich-text__br")) gap.replaceWith("~");
  for (const box of copy.querySelectorAll("blockquote, pre"))
    box.replaceWith(`[${box.textContent}]`);
  return copy.textContent!;
}

// extra/section/blank-lines, blank-lines-edges, blank-lines-marks, blank-lines-blocks
describe("an empty line in mrkdwn", () => {
  it.each([
    ["one break is a new line", "a\nb", "a/b"],
    ["each empty line is a gap", "a\n\nb\n\n\nc\n\n\n\nd", "a~b~~c~~~d"],
    ["breaks of Windows count alike", "a\r\nb\r\n\r\nc", "a/b~c"],
    ["and around a quote", "a\r\n\r\n> q\r\n\r\nb", "a~[q]~b"],
    ["and around a code block", "a\r\n\r\n```c```\r\n\r\nb", "a~[c]~b"],
    ["none shows at the start and the end", "\n\na\n\n", "a"],
    ["nor a single one there", "\na\n", "a"],
    ["nor one before or after a mark", "\n*a*\n\n", "a"],
    ["a line with only a space is a whole line", "a\n \nb", "a/ /b"],
    ["between marks", "*a*\n\n_b_\n\n<https://example.com|c>", "a~b~c"],
    ["around a quote", "a\n\n> q\n\nb", "a~[q]~b"],
    ["around a code block", "a\n\n```c```\n\nb", "a~[c]~b"],
    ["two after a quote", "> q\n\n\nb", "[q]~~b"],
    ["none around blocks without one", "a\n> q\nb\n```c```\nd", "a[q]b[c]d"],
    ["in a quote it is a whole line", "> a\n>\n> b", "[a//b]"],
    ["and in one of >>>", ">>> a\n\nb", "[a//b]"],
    ["in a code block it is a whole line", "```a\n\nb```", "[a\n\nb]"],
  ])("%s", (_, text, expected) => {
    expect(drawn(text)).toBe(expected);
  });

  it.each([
    ["two quotes", "> a", "> b", "[a]", "[b]"],
    ["two code blocks", "```a```", "```b```", "[a]", "[b]"],
    ["a quote and a code block", "> a", "```b```", "[a]", "[b]"],
    ["a code block and a quote", "```a```", "> b", "[a]", "[b]"],
  ])("leaves a gap between %s", (_, first, second, one, other) => {
    expect(drawn(`${first}\n\n${second}`)).toBe(`${one}~${other}`);
    cleanup();
    expect(drawn(`${first}\n\n\n${second}`)).toBe(`${one}~~${other}`);
  });

  it("is a gap in a confirm dialog too", () => {
    const text = (value: string) => ({ type: "plain_text", text: value });
    const confirm = {
      title: text("Sure?"),
      text: { type: "mrkdwn", text: "a\n\nb\n" },
      confirm: text("Yes"),
      deny: text("No"),
    };
    const button = { type: "button", action_id: "go", text: text("Go"), confirm };
    render(<Message blocks={[{ type: "actions", elements: [button] }] as never} />);
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(marked(screen.getByRole("alertdialog").querySelector(".sbk-mrkdwn")!)).toBe("a~b");
  });
});
