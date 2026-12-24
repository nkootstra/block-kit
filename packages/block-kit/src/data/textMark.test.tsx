import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { readText } from "../emoji/readText";
import { markText } from "./textMark";

afterEach(cleanup);

const marked = (text: string, start: number, end: number) => {
  const { container } = render(<>{markText(text, 0, { start, end })}</>);
  return [
    readText(container),
    ...Array.from(container.querySelectorAll(".sbk-data-table__match"), readText),
  ];
};

describe("markText", () => {
  it("marks the match after an emoji, which is two characters of the text", () => {
    expect(marked("🎉 done now", 3, 7)).toEqual(["🎉 done now", "done"]);
  });

  it("marks an emoji whole when the match covers a part of it", () => {
    expect(marked("a👍🏽b", 1, 3)).toEqual(["a👍🏽b", "👍🏽"]);
    expect(marked("a👍🏽b", 3, 6)).toEqual(["a👍🏽b", "👍🏽b"]);
  });

  it.each([
    ["with the text selector", "a ✅\ufe0e b", "✅"],
    ["of a pair in two skin tones", "a 👩🏽‍🤝‍👨🏿 b", "👩"],
  ])("draws no image for a character %s because the match cuts it", (_, text, match) => {
    const start = text.indexOf(match);
    const { container } = render(<>{markText(text, 0, { start, end: start + match.length })}</>);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe(text);
    expect(container.querySelector(".sbk-data-table__match")?.textContent).toBe(match);
  });
});
