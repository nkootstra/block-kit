import { describe, expect, it } from "bun:test";
import { subpixelShift } from "./subpixel";

describe("subpixelShift", () => {
  it("moves ours forward to the reference's fraction when that is nearer", () => {
    // A reference dialog on a whole pixel; ours centred to start at .75.
    expect(subpixelShift(296, 373.75)).toBe(0.25);
  });

  it("moves ours back when that is nearer", () => {
    expect(subpixelShift(12.25, 40.5)).toBe(-0.25);
  });

  it("takes the forward half pixel when both ways are as far", () => {
    expect(subpixelShift(373.25, 296.75)).toBe(0.5);
    expect(subpixelShift(0.75, 3.25)).toBe(0.5);
  });

  it("leaves a root that already starts at the reference's fraction where it is", () => {
    expect(subpixelShift(105.5, 7.5)).toBe(0);
    expect(subpixelShift(0, 64)).toBe(0);
  });

  it("ignores a difference smaller than Chromium's 1/64px layout unit", () => {
    expect(subpixelShift(20, 31.01)).toBe(0);
  });

  it("works for roots above or left of the page's origin", () => {
    expect(subpixelShift(-0.25, 4)).toBe(-0.25);
  });
});
