import { describe, expect, it } from "bun:test";
import { centerTitles } from "./titleMiddle";

const span = (style: string) => `<span class="title" style="display:block;${style}">Value</span>`;

describe("centerTitles", () => {
  it.each([
    ["area-twelve-series", "32.15625px", "16.0742px", "16.078125px"],
    // From 100px up the origin has one digit less.
    ["video/longest", "286.0625px", "143.027px", "143.03125px"],
  ])("turns the title of %s around the middle of its frozen box", (_, width, origin, middle) => {
    const style = (x: string) =>
      span(`height:18px;rotate:-90deg;transform-origin:${x} 9px;width:${width}`);
    expect(centerTitles(style(origin))).toBe(style(middle));
  });

  it.each([
    ["already turns around it", "rotate:-90deg;transform-origin:26.3906px 9px;width:52.78125px"],
    ["turns a whole unit off it", "rotate:-90deg;transform-origin:16.0703px 9px;width:32.15625px"],
    ["turns around its edge", "rotate:-90deg;transform-origin:0px 9px;width:32.15625px"],
    ["isn't turned", "transform-origin:16.0742px 9px;width:32.15625px"],
    ["is upside down", "rotate:180deg;transform-origin:16.0742px 9px;width:32.15625px"],
    ["is too wide to tell", "rotate:-90deg;transform-origin:1000.12px 9px;width:2000.25px"],
    ["has no frozen width", "rotate:-90deg;transform-origin:16.0742px 9px"],
  ])("leaves a box that %s", (_, style) => {
    expect(centerTitles(span(style))).toBe(span(style));
  });
});
