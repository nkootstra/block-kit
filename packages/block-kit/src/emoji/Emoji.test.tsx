import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Emoji } from "./Emoji";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("<Emoji>", () => {
  // catalog/rich-text/emoji@hover-emoji-1: Slack's tooltip shows the emoji again, 64px on a white
  // tile, above its shortcode.
  it("previews the emoji above its shortcode in the hover tooltip", () => {
    render(<Emoji name="basketball" />);
    fireEvent.mouseEnter(screen.getByRole("img", { name: "basketball emoji" }));
    act(() => vi.advanceTimersByTime(300));
    const tip = screen.getByRole("tooltip");
    const preview = tip.querySelector("img");
    expect(preview?.getAttribute("src")).toBe(
      screen.getAllByRole("img", { name: "basketball emoji" })[0]?.getAttribute("src"),
    );
    expect(preview?.getAttribute("alt")).toBe("");
    expect(tip.textContent).toBe(":basketball:");
  });

  // extra/fidelity/text-object/unicode-emoji, extra/context/mixed, extra/rich-text/mentions-and-styles
  it.each([
    ["white_check_mark", undefined, "white check mark emoji"],
    ["flag-nl", undefined, "flag nl emoji"],
    ["-1", undefined, "-1 emoji"],
    ["+1", 2, "+1 emoji with light skin tone"],
    ["wave", 3, "wave emoji with medium-light skin tone"],
    ["+1", 4, "+1 emoji with medium skin tone"],
  ])("names %s in tone %s for screen readers as Slack does", (name, skinTone, label) => {
    render(<Emoji name={name} skinTone={skinTone} />);
    const image = screen.getByRole("img", { name: label });
    expect(image.getAttribute("alt")).toBe(`:${name}:${skinTone ? `:skin-tone-${skinTone}:` : ""}`);
  });
});
