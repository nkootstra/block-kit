import { describe, expect, it } from "bun:test";
import { numberOption, option, positional } from "./args";

describe("option", () => {
  it("reads the value after the equals sign, which may hold one itself", () => {
    expect(option(["--base=http://localhost:5180/?a=b", "--check"], "base")).toBe(
      "http://localhost:5180/?a=b",
    );
  });

  it("is undefined for an option that isn't given, also when another starts with its name", () => {
    expect(option(["--baseline=x"], "base")).toBeUndefined();
  });
});

describe("positional", () => {
  it("keeps the arguments that aren't options", () => {
    expect(positional(["catalog/", "--check", "extra/"])).toEqual(["catalog/", "extra/"]);
  });
});

describe("numberOption", () => {
  it("reads a number, and falls back when the option isn't given", () => {
    expect(numberOption(["--tolerance=0.25"], "tolerance", 0.1)).toBe(0.25);
    expect(numberOption([], "tolerance", 0.1)).toBe(0.1);
  });

  // Number("abc") is NaN, and every comparison with NaN is false: `--tolerance=abc` made
  // compare.ts --check report no regression at all.
  it("refuses a value that isn't a number", () => {
    expect(() => numberOption(["--tolerance=abc"], "tolerance", 0.1)).toThrow(
      "--tolerance=abc: expected a number",
    );
    expect(() => numberOption(["--tolerance="], "tolerance", 0.1)).toThrow();
  });
});
