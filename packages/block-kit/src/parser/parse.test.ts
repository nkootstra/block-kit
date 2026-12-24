import { describe, expect, it } from "vitest";
import { expectLinearTime } from "../test-utils";
import { parse } from "./parse";

const inline = (text: string, verbatim = false) => parse(text, { verbatim }).children;

describe("parse", () => {
  it("keeps plain text and newlines", () => {
    expect(inline("hello\nworld")).toEqual([{ type: "text", value: "hello\nworld" }]);
  });

  it("decodes the three Slack entities", () => {
    expect(inline("a &amp; b &lt;c&gt;")).toEqual([{ type: "text", value: "a & b <c>" }]);
  });

  it("parses bold, italic and strike, including nesting", () => {
    expect(inline("*bold _both_* ~gone~")).toEqual([
      {
        type: "bold",
        children: [
          { type: "text", value: "bold " },
          { type: "italic", children: [{ type: "text", value: "both" }] },
        ],
      },
      { type: "text", value: " " },
      { type: "strike", children: [{ type: "text", value: "gone" }] },
    ]);
  });

  it("requires word boundaries around markers", () => {
    expect(inline("snake_case_name")).toEqual([{ type: "text", value: "snake_case_name" }]);
    expect(inline("2*3*4")).toEqual([{ type: "text", value: "2*3*4" }]);
  });

  it("rejects spans with padding whitespace or that cross lines", () => {
    expect(inline("* not bold *")).toEqual([{ type: "text", value: "* not bold *" }]);
    expect(inline("*a\nb*")).toEqual([{ type: "text", value: "*a\nb*" }]);
  });

  it("does not format inside inline code", () => {
    expect(inline("`*x*` y")).toEqual([
      { type: "code", value: "*x*" },
      { type: "text", value: " y" },
    ]);
  });

  it("parses preformatted blocks and trims fence newlines", () => {
    expect(inline("before\n```\nconst a = 1 &lt; 2;\n```\nafter")).toEqual([
      { type: "text", value: "before" },
      { type: "preformatted", value: "const a = 1 < 2;" },
      { type: "text", value: "after" },
    ]);
  });

  it("groups quote lines and supports >>>", () => {
    expect(inline("&gt; one\n> two\nthree")).toEqual([
      { type: "quote", children: [{ type: "text", value: "one\ntwo" }] },
      { type: "text", value: "three" },
    ]);
    expect(inline("a\n>>> b\nc")).toEqual([
      { type: "text", value: "a" },
      { type: "quote", children: [{ type: "text", value: "b\nc" }] },
    ]);
  });

  it("parses links with and without labels", () => {
    expect(inline("<https://slack.com|*Slack*> <mailto:a@b.co>")).toEqual([
      {
        type: "link",
        url: "https://slack.com",
        children: [{ type: "bold", children: [{ type: "text", value: "Slack" }] }],
      },
      { type: "text", value: " " },
      { type: "link", url: "mailto:a@b.co" },
    ]);
  });

  // extra/fidelity/confirm/bare-links: the mark after a bare URL is part of the link, so nothing
  // closes the span.
  it.each([
    ["*https://e.com/a*", ["*", "https://e.com/a*"]],
    ["_https://e.com/a_", ["_", "https://e.com/a_"]],
    ["*see https://e.com/a.*", ["*see ", "https://e.com/a.*"]],
  ])("doesn't format %j, whose URL takes the closing mark", (text, [before, url]) => {
    expect(inline(text)).toEqual([
      { type: "text", value: before },
      { type: "link", url, children: [{ type: "text", value: url }] },
    ]);
  });

  it("closes a span after a URL that ends before the mark", () => {
    expect(inline("*https://e.com/a now*")).toMatchObject([
      { type: "bold", children: [{ type: "link", url: "https://e.com/a" }, { value: " now" }] },
    ]);
    expect(inline("*<https://e.com/a>*")).toMatchObject([
      { type: "bold", children: [{ type: "link", url: "https://e.com/a" }] },
    ]);
    // A verbatim text has no bare links to take the mark.
    expect(inline("*https://e.com/a*", true)).toEqual([
      { type: "bold", children: [{ type: "text", value: "https://e.com/a" }] },
    ]);
  });

  it("links a bare URL in code unless verbatim", () => {
    const value = "GET https://e.com/a_b?x=1&amp;y=2 now";
    expect(inline(`\`${value}\``)).toEqual([
      {
        type: "code",
        value: "GET https://e.com/a_b?x=1&y=2 now",
        children: [
          { type: "text", value: "GET " },
          {
            type: "link",
            url: "https://e.com/a_b?x=1&y=2",
            children: [{ type: "text", value: "https://e.com/a_b?x=1&y=2" }],
          },
          { type: "text", value: " now" },
        ],
      },
    ]);
    expect(inline("`https://e.com/a`", true)).toEqual([{ type: "code", value: "https://e.com/a" }]);
  });

  // A confirm dialog's text (extra/fidelity/confirm/bare-links@confirm): the mark after a bare URL is
  // part of the link, and a backtick ends it.
  it.each([
    ["*https://e.com/a*", ["*", "https://e.com/a*"]],
    ["_https://e.com/a_", ["_", "https://e.com/a_"]],
    ["`https://e.com/a`", ["`", "https://e.com/a", "`"]],
    ["*see https://e.com/a.*", ["*see ", "https://e.com/a.*"]],
  ])("links the URL of %j as Slack does, unformatted", (text, parts) => {
    const { children } = parse(text, { formatting: false });
    expect(
      children.map((node) =>
        node.type === "link" ? node.url : node.type === "text" && node.value,
      ),
    ).toEqual(parts);
    expect(children.map((node) => node.type)).toEqual(
      parts.map((part) => (part.startsWith("https") ? "link" : "text")),
    );
  });

  it("auto-links bare URLs unless verbatim", () => {
    expect(inline("see https://slack.com.")).toEqual([
      { type: "text", value: "see " },
      {
        type: "link",
        url: "https://slack.com",
        children: [{ type: "text", value: "https://slack.com" }],
      },
      { type: "text", value: "." },
    ]);
    expect(inline("see https://slack.com", true)).toEqual([
      { type: "text", value: "see https://slack.com" },
    ]);
  });

  it("parses mentions, broadcasts and user groups", () => {
    expect(inline("<@U1> <#C1|general> <!subteam^S1|@devs> <!here>")).toEqual([
      { type: "user", id: "U1" },
      { type: "text", value: " " },
      { type: "channel", id: "C1", label: "general" },
      { type: "text", value: " " },
      { type: "usergroup", id: "S1", label: "@devs" },
      { type: "text", value: " " },
      { type: "broadcast", range: "here" },
    ]);
  });

  it("parses dates with optional link", () => {
    expect(inline("<!date^1392734382^{date_short} at {time}^https://x.co|Feb 18>")).toEqual([
      {
        type: "date",
        timestamp: 1392734382,
        format: "{date_short} at {time}",
        url: "https://x.co",
        fallback: "Feb 18",
      },
    ]);
  });

  it("keeps a date with no timestamp and no fallback as text", () => {
    expect(inline("<!date^soon^{date_short}>")).toEqual([
      { type: "text", value: "<!date^soon^{date_short}>" },
    ]);
  });

  it("parses emoji with skin tones", () => {
    expect(inline(":wave: :thumbsup::skin-tone-3:")).toEqual([
      { type: "emoji", name: "wave" },
      { type: "text", value: " " },
      { type: "emoji", name: "thumbsup", skinTone: 3 },
    ]);
  });

  it("keeps unrecognized angle markup as text", () => {
    expect(inline("a <b> c")).toEqual([{ type: "text", value: "a <b> c" }]);
  });
});

describe("parse on hostile input", () => {
  // Each of these took seconds to minutes before the parser stopped rescanning the line for every
  // marker and every unclosed `<` or backtick. 100 KB is far past any Slack text limit; each is
  // timed against a quarter of its length, so the bound only catches a return to quadratic time.
  const cases: Record<string, (n: number) => string> = {
    "markers before unclosed <": (n) => "*a <".repeat(n / 4),
    "italics before unclosed <": (n) => "_a <".repeat(n / 4),
    "markers before an unclosed backtick": (n) => "*a `".repeat(n / 4),
    "markers with no closer": (n) => "*a ".repeat(Math.floor(n / 3)),
    "bare URLs after unclosed markers": (n) => "*a http://b ".repeat(Math.floor(n / 12)),
    "a long bare URL after a marker": (n) => `*http://${"a*".repeat(n / 2)}`,
    "bare URLs in code": (n) => `\`${"http://b ".repeat(Math.floor(n / 9))}\``,
    "unclosed <": (n) => "<".repeat(n),
    "a bare URL with punctuation before its end": (n) => `http://a${"!".repeat(n)}a`,
  };

  it.each(Object.entries(cases))("parses %s in linear time", (_, text) => {
    expectLinearTime((n) => parse(text(n)), 100_000);
    expectLinearTime((n) => parse(text(n), { formatting: false }), 100_000);
    const root = parse(text(100_000));
    expect(root.children.length).toBeGreaterThan(0);
  });
});
