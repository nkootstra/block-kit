import { describe, expect, it } from "vitest";
import { imageUrl, safeUrl } from "./safeUrl";
import { expectLinearTime } from "./test-utils";

describe("safeUrl", () => {
  it.each([
    "https://example.com/docs",
    "http://example.com",
    "mailto:name@example.com",
    "tel:+15550100",
    "slack://channel?team=T0123456789&id=C0123456789",
    "/settings",
    "#section",
    "?tab=2",
    "//example.com/path",
    // Browsers read a backslash as a slash, so these lead to example.com as well.
    "/\\example.com/path",
    "\\\\example.com/path",
    "docs/page:2",
  ])("keeps %j", (url) => {
    expect(safeUrl(url)).toBe(url);
  });

  it("writes a kept scheme in lowercase, as browsers read it", () => {
    expect(safeUrl("HTTPS://EXAMPLE.COM")).toBe("https://EXAMPLE.COM");
    expect(safeUrl("Data:image/png;base64,AA", { image: true })).toBe("data:image/png;base64,AA");
  });

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "\tjavascript:alert(1)",
    " javascript:alert(1)",
    "\u0000javascript:alert(1)",
    "java\tscript:alert(1)",
    "java\nscript:alert(1)",
    "java\rscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "telnet://example.com",
    "tels:+15550100",
    "",
    "  ",
  ])("drops %j", (url) => {
    expect(safeUrl(url)).toBeUndefined();
  });

  it("leaves an HTML entity alone: it is never decoded, so it can't spell a scheme", () => {
    // `&#10;` stays five literal characters in an href, so this is a relative URL, not javascript:.
    expect(safeUrl("java&#10;script:alert(1)")).toBe("java&#10;script:alert(1)");
  });

  it("trims what a browser trims and keeps the rest", () => {
    expect(safeUrl("  https://example.com/a\tb  ")).toBe("https://example.com/ab");
  });

  it("keeps an image's own data:image/ URL only when asked to", () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    expect(safeUrl(png)).toBeUndefined();
    expect(safeUrl(png, { image: true })).toBe(png);
    expect(safeUrl("data:text/html,<script>alert(1)</script>", { image: true })).toBeUndefined();
    expect(safeUrl("javascript:alert(1)", { image: true })).toBeUndefined();
  });

  it.each(["blob:https://example.com/0f1e", "BLOB:https://example.com/0f1e", " b\nlob:null/0f1e"])(
    "drops %j, an image's own too",
    (url) => {
      expect(safeUrl(url)).toBeUndefined();
      expect(safeUrl(url, { image: true })).toBeUndefined();
    },
  );

  it("takes linear time on a long run of control characters", () => {
    const controls = (n: number) => `${"\u0000".repeat(n)}x${"\u0000".repeat(n)}`;
    expect(safeUrl(controls(100_000))).toBe("x");
    expectLinearTime((n) => safeUrl(controls(n)), 100_000);
  });

  it("drops a missing url", () => {
    expect(safeUrl(undefined)).toBeUndefined();
  });
});

describe("imageUrl", () => {
  it.each([
    "https://example.com/a.png",
    "http://example.com/a.png",
    "/a.png",
    "./a.png",
    "../a.png",
    "//example.com/a.png",
    "?a",
    "data:image/png;base64,iVBORw0KGgo=",
    "blob:https://example.com/0f1e",
  ])("keeps %s as it is", (url) => {
    expect(imageUrl(url)).toBe(url);
  });

  // React's server renderer keys its image preloads by `src` in a plain object, so an image whose
  // URL is `hasOwnProperty` makes the next image's render throw.
  it.each([
    ["a.png", "./a.png"],
    ["hasOwnProperty", "./hasOwnProperty"],
    ["__proto__", "./__proto__"],
    ["\\\\example.com\\a.png", "./\\\\example.com\\a.png"],
  ])("spells the bare name %s as a relative path", (url, expected) => {
    expect(imageUrl(url)).toBe(expected);
  });

  it.each([["javascript:alert(1)"], [""], [{ toString: 1 }], [["https://example.com/a.png"]], [1]])(
    "drops %j",
    (url) => {
      expect(imageUrl(url)).toBeUndefined();
    },
  );
});
