import { describe, expect, it } from "vitest";
import { shortUrl } from "./shortUrl";

describe("shortUrl", () => {
  // As captured in Slack (extra/fidelity/markdown/links and short-links).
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
    ["https://example.com/a/b/c/d", "example.com/a/b/c/d"],
    [
      "https://example.com/a-very-long-first-part-of-the-path/and-a-very-long-second-part-of-the-path",
      "example.com/a-very-long-first-part-of-the-path/and-a-very-long-second-part-of-the-path",
    ],
    ["https://example.com/docs/guides/setup/", "example.com/docs/guides/setup"],
    ["https://example.com/docs/?a=b", "example.com/docs?a=b"],
    ["https://example.com?a=b", "example.com?a=b"],
    ["https://example.com#part", "example.com#…"],
    ["https://example.com/#part", "example.com/#…"],
    [
      "https://example.com/a?first=one-long-value&second=another-long-value&third=a-third-long-value&fourth=the-last-long-value",
      "example.com/a?first=one-long-value&second=another-long-value&…",
    ],
    ["https://Example.com/Docs", "Example.com/Docs"],
    ["https://www.example.com/docs/guides/setup", "example.com/docs/guides/setup"],
    ["https://example.com/caf%C3%A9", "example.com/…"],
    ["https://example.com/café", "example.com/café"],
  ])("shortens %s", (url, label) => {
    expect(shortUrl(url)).toBe(label);
  });

  // Inferred, not captured.
  it("keeps the www of a host that is www.com itself", () => {
    expect(shortUrl("https://www.com/x")).toBe("www.com/x");
    expect(shortUrl("https://www.www.com/x")).toBe("www.com/x");
  });

  it("writes characters that would turn the label's reading order in % codes", () => {
    expect(shortUrl("https://example.com/\u202Egpj.exe")).toBe("example.com/%E2%80%AEgpj.exe");
    expect(shortUrl("https://example.com/a?b=\u2067c")).toBe("example.com/a?b=%E2%81%A7c");
    expect(shortUrl("https://ex\u200Fample.com/#a")).toBe("ex%E2%80%8Fample.com/#…");
  });
});
