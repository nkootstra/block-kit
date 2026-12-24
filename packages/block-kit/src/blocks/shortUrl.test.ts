import { describe, expect, it } from "vitest";
import { shortUrl } from "./shortUrl";

describe("shortUrl", () => {
  // As captured in Slack (extra/fidelity/markdown/links).
  it.each([
    ["https://example.com", "example.com"],
    ["https://example.com/", "example.com"],
    ["http://example.com/docs/", "example.com/docs"],
    ["http://www.example.com/docs", "example.com/docs"],
    ["https://example.com:8080/a", "example.com/a"],
    ["https://example.com/a?b=c", "example.com/a?b=c"],
    ["https://example.com/a#b", "example.com/a#…"],
    ["https://example.com/a%20b", "example.com/a%20b"],
    [
      "https://example.com/releases/2026/december/notes/a-very-long-page-name-that-goes-on-and-on?query=one&other=two#section-three",
      "example.com/releases/…/a-very-long-page-name-that-goes-on-and-on?query=one&other=two#…",
    ],
  ])("shortens %s", (url, label) => {
    expect(shortUrl(url)).toBe(label);
  });
});
