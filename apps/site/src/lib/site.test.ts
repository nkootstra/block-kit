import { describe, expect, it } from "bun:test";
import { copyright } from "./site";

describe("copyright", () => {
  it("names the LICENSE's holder and year", () => {
    expect(copyright(new Date("2026-12-06"))).toBe("© 2026 Niels Kootstra");
  });

  it("runs from the first year to the build's", () => {
    expect(copyright(new Date("2028-01-01"))).toBe("© 2026–2028 Niels Kootstra");
  });
});
