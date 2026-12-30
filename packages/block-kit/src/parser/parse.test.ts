import { describe, expect, it } from "vitest";
import { expectLinearTime } from "../test-utils";
import { decodeEntities, parse, storeMrkdwn } from "./parse";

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

  it("keeps every line break where a blank line stands next to a quote or a code block", () => {
    expect(inline("a\n\n> q\n\n```c```\n\nb")).toEqual([
      { type: "text", value: "a\n\n" },
      { type: "quote", children: [{ type: "text", value: "q" }] },
      { type: "text", value: "\n\n" },
      { type: "preformatted", value: "c" },
      { type: "text", value: "\n\nb" },
    ]);
  });

  // The output an app that draws the nodes itself has always had.
  it.each([
    ["after a quote", "> q\n", { type: "quote", children: [{ type: "text", value: "q" }] }],
    ["before a quote", "\n> q", { type: "quote", children: [{ type: "text", value: "q" }] }],
    ["before a code block", "\n```c```", { type: "preformatted", value: "c" }],
    ["after a code block", "```c```\n", { type: "preformatted", value: "c" }],
  ])("leaves out a single line break %s at either end of the text", (_, text, block) => {
    expect(inline(text)).toEqual([block]);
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

  // extra/section/bare-domains, domain-edges, domain-edges-more: `⟦...⟧` marks the link.
  it.each([
    "(⟦example.com⟧) and [⟦example.com⟧]",
    "⟦example.com⟧, ⟦example.nl⟧; ⟦example.org⟧: ⟦example.net⟧!",
    "⟦example.com⟧'s and example.com-based",
    "⟦example.com?a=1⟧ and ⟦example.com#top⟧",
    "/example.com and a/example.com",
    "-⟦example.com⟧ and ⟦example-.com⟧",
    "⟦ex_ample.com⟧ and ⟦_dmarc.example.com⟧",
    "example..com and .⟦example.com⟧",
    "⟦bücher.com⟧ and ⟦é.example.com⟧",
    "1.com and ⟦12.34.nl⟧ and a.b.c.nl",
    "x.com and ⟦t.co/abc⟧ and x.com/a",
    "example.com.dev and ⟦example.dev.com⟧",
    "⟦example.md/a⟧ and example.md and example.dev/a",
    "⟦www.example.md⟧ and www.example.dev",
    "README.md and index.ts and 1.2.3.4 and v1.2.3",
    "⟦example.com:abc⟧ and ⟦example.com:8080/a⟧",
    "⟦Example.Com⟧ and ⟦EXAMPLE.COM⟧",
    "=⟦example.com⟧ and $⟦example.com⟧ and #⟦example.com⟧",
    "⟦example.com⟧|a and ⟦example.com⟧…",
    "example.com_ and ⟦example.com⟧* and ⟦example.com⟧~",
    "⟦example.com/⟧ and ⟦example.com⟧? and ⟦example.com#⟧",
    "⟦example.com⟧\\a and example.com@a and ⟦example.com;a⟧",
    "⟦example.com⟧,⟦example.nl⟧ and ⟦example.com/a,b⟧",
    "⟦co.uk⟧ and example.com- and example.com日本",
    "⟦+example.com⟧ and ⟦%example.com⟧ and ~/example.com",
    "https:⟦example.com⟧ and ://example.com and https://*.⟦example.com/a⟧",
    '(⟦user@example.com⟧) and "⟦user@example.com⟧" and [user@example.com]',
    "⟦user.name+tag@example.com⟧ and ⟦user_name@example.com⟧ and ⟦user-a@example.com⟧",
    "⟦user@example.com⟧/a and ⟦user@example.com⟧?a=b and ⟦user@example.com⟧:80",
    "⟦user@sub.example.com⟧ and ⟦User@Example.com⟧ and user@example.COM",
    "a@b@example.com and @example.com and user@localhost and user@1.2.3.4",
    ".user@example.com and user.@example.com and user..a@example.com",
    "üser@example.com and user@bücher.com and user@ex_ample.com",
    "⟦mailto:user@example.test⟧ and ⟦MAILTO:user@example.com⟧ and foo:user@example.com",
    "⟦user@example.com⟧'s and ⟦user@example.com⟧-a and user@example.com_",
    ",user@example.com and =user@example.com and /user@example.com and |user@example.com",
    "o'⟦user@example.com⟧ and user%a@example.com and user@example..com",
    "user@example.com.test and ⟦user@example.test.md⟧ and user@example.test",
    "⟦1@example.com⟧ and ⟦user@example.md⟧",
  ])("links the addresses without http in %s, in code and outside it", (marked) => {
    const parts = marked.split(/[⟦⟧]/);
    const typed = parts.join("");
    const nodes = parts.flatMap((value, i): object[] => {
      const text = { type: "text", value };
      if (i % 2 === 0) return value ? [text] : [];
      const isMail = /^[^/;]*@/.test(value);
      const scheme = /^mailto:/i.test(value) ? "" : isMail ? "mailto:" : "http://";
      return [{ type: "link", url: scheme + value, children: [text] }];
    });
    expect(inline(typed)).toEqual(nodes);
    expect(inline(`\`${typed}\``)).toMatchObject([
      nodes.length > 1 ? { type: "code", children: nodes } : { type: "code", value: typed },
    ]);
    expect(inline(typed, true)).toEqual([{ type: "text", value: typed }]);
  });

  // extra/section/subdomain-edges
  it.each([
    "[user@mail.example.com]",
    "=user@mail.example.com",
    ",user@mail.example.com",
    "to:user@mail.example.com",
    "&lt;user@mail.example.com&gt;",
    "üser@mail.example.com",
    "user@mail.example.COM",
    "/sub.example.com",
    "/-sub.example.com",
    "a/sub.example.com",
    "~/sub.example.com/x",
    "//example.com/x",
    "//cdn.example.com/x",
    "sub.example.com.dev",
  ])("links no part of %s", (typed) => {
    const value = decodeEntities(typed);
    expect(inline(typed)).toEqual([{ type: "text", value }]);
    expect(inline(`\`${typed}\``)).toEqual([{ type: "code", value }]);
  });

  // extra/section/subdomain-edges
  it.each(["ftp://sub.example.com/a", "ftp://example.com/a"])("links %s", (url) => {
    const link = { type: "link", url, children: [{ type: "text", value: url }] };
    expect(inline(url)).toEqual([link]);
    expect(inline(`\`${url}\``)).toMatchObject([{ type: "code", children: [link] }]);
  });

  it("links no part of an email in a formatted span", () => {
    expect(inline("*user@mail.example.com*")).toEqual([
      { type: "bold", children: [{ type: "text", value: "user@mail.example.com" }] },
    ]);
  });

  // extra/section/domain-edges, domain-edges-more
  it("reads the marks around an address without http as Slack does", () => {
    const link = (typed: string, url: string) => ({
      type: "link",
      url,
      children: [{ type: "text", value: typed }],
    });
    const host = link("example.com", "http://example.com");
    const mail = link("user@example.com", "mailto:user@example.com");
    const text = (value: string) => ({ type: "text", value });
    const cases: [string, object[]][] = [
      ["*example.com*", [{ type: "bold", children: [host] }]],
      ["*example.com/a*", [text("*"), link("example.com/a*", "http://example.com/a*")]],
      ["~example.com~", [{ type: "strike", children: [host] }]],
      ["_example.com_", [{ type: "italic", children: [text("example.com")] }]],
      ["_see example.com_", [{ type: "italic", children: [text("see example.com")] }]],
      ["_example.com now_", [link("_example.com", "http://_example.com"), text(" now_")]],
      ["*user@example.com*", [{ type: "bold", children: [text("user@example.com")] }]],
      ["_user@example.com_", [{ type: "italic", children: [text("user@example.com")] }]],
      ["*see user@example.com*", [{ type: "bold", children: [text("see "), mail] }]],
      [
        "_see user@example.com now_",
        [{ type: "italic", children: [text("see "), mail, text(" now")] }],
      ],
      [">example.com", [{ type: "quote", children: [host] }]],
      [">user@example.com", [{ type: "quote", children: [text("user@example.com")] }]],
      ["> user@example.com", [{ type: "quote", children: [mail] }]],
      ["&lt;example.com&gt;", [text("<example.com>")]],
      ["&lt;user@example.com&gt;", [text("<user@example.com>")]],
      [":wave:example.com", [{ type: "emoji", name: "wave" }, host]],
      ["example.com:wave:", [link("example.com:wave", "http://example.com:wave"), text(":")]],
      ["日本example.com", [link("xn--example-bs3o55g.com", "http://日本example.com")]],
    ];
    for (const [typed, nodes] of cases) expect([typed, inline(typed)]).toEqual([typed, nodes]);
  });

  // extra/fidelity/text-object/bare-domains
  it("links an address without http in <...>", () => {
    const label = [{ type: "text", value: "a label" }];
    expect(inline("<example.com|a label>")).toEqual([
      { type: "link", url: "http://example.com", children: label },
    ]);
    expect(inline("<example.com/a|a label>")).toEqual([
      { type: "link", url: "http://example.com/a", children: label },
    ]);
    expect(inline("<example.com>")).toEqual([
      {
        type: "link",
        url: "http://example.com",
        children: [{ type: "text", value: "example.com" }],
      },
    ]);
    for (const typed of ["<example.dev|a>", "<user@example.com|a>", "<README.md|a>"]) {
      expect(inline(typed)).toEqual([{ type: "text", value: typed }]);
    }
  });

  // extra/section/url-ends: Slack writes it so in the address too.
  it("writes a | in a URL as %7C, in the address and in its text", () => {
    const url = "https://e.com/a%7Cb";
    expect(inline("https://e.com/a|b")).toEqual([
      { type: "link", url, children: [{ type: "text", value: url }] },
    ]);
  });

  // extra/section/url-ends-more: the address stays as typed. A user name isn't the host, so it doesn't
  // count (inferred). In the last two, `\u0430` is the Cyrillic letter that looks like an a.
  it.each([
    ["https://example.com日本", "https://example.xn--com-v08fl0d"],
    ["http://bücher.example/a", "http://bücher.example/a"],
    ["http://例え.example/a", "http://例え.example/a"],
    ["https://name@ex\u0430mple.test/a", "https://name@xn--exmple-4nf.test/a"],
    ["https://\u0430b@example.com/a", "https://\u0430b@example.com/a"],
  ])("shows %s as %s", (url, value) => {
    expect(inline(url)).toEqual([{ type: "link", url, children: [{ type: "text", value }] }]);
  });

  it("closes a span after a URL that ends before the mark", () => {
    // Without a path the mark isn't part of the URL (extra/section/url-ends-more).
    expect(inline("*https://e.com*")).toMatchObject([
      { type: "bold", children: [{ type: "link", url: "https://e.com" }] },
    ]);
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

  it.each([
    ["&lt;br&gt; https://e.com/a&gt;", ["<br> ", "https://e.com/a", ">"]],
    ['&lt;b href="https://e.com/a"&gt;', ['<b href="', "https://e.com/a", '">']],
    ["https://e.com/a?x=1&amp;y=2&lt;br&gt;", ["", "https://e.com/a?x=1&y=2", "<br>"]],
    ["https://e.com/a&amp; b", ["", "https://e.com/a&", " b"]],
  ])("ends the bare URL in %j before an escaped < or >, in code and outside it", (text, parts) => {
    const [before, url, after] = parts;
    const nodes = [
      ...(before ? [{ type: "text", value: before }] : []),
      { type: "link", url, children: [{ type: "text", value: url }] },
      { type: "text", value: after },
    ];
    expect(inline(text)).toEqual(nodes);
    expect(inline(`\`${text}\``)).toEqual([
      { type: "code", value: parts.join(""), children: nodes },
    ]);
  });

  it("doesn't link a URL right after an escaped <, in code and outside it", () => {
    for (const url of ["https://e.com/a", "https://www.e.com/a", "www.e.com"]) {
      const shown = `<${url}> b`;
      expect(inline(`&lt;${url}&gt; b`)).toEqual([{ type: "text", value: shown }]);
      expect(inline(`\`&lt;${url}&gt; b\``)).toEqual([{ type: "code", value: shown }]);
    }
  });

  // extra/section/urls-in-code
  it.each(["&gt;", ">", "&gt;&gt;&gt;"])("doesn't link a URL right after a quote's %s", (mark) => {
    const url = "https://e.com/a";
    expect(inline(`${mark}${url}`)).toEqual([
      { type: "quote", children: [{ type: "text", value: url }] },
    ]);
    expect(inline(`${mark} ${url}`)).toMatchObject([{ type: "quote", children: [{ url }] }]);
    expect(inline(`&gt; a\n&gt;${url}\n&gt; ${url}`)).toMatchObject([
      { type: "quote", children: [{ value: `a\n${url}\n` }, { url }] },
    ]);
  });

  it("doesn't link a URL right after an escaped > in a line", () => {
    expect(inline("a &gt;https://e.com/a")).toEqual([
      { type: "text", value: "a >https://e.com/a" },
    ]);
  });

  it.each([true, false])("links <url> and <url|label> in code, with verbatim %s", (verbatim) => {
    const value = "a <https://www.e.com/a> <http://www.e.com|www.e.com> b";
    expect(inline(`\`${value}\``, verbatim)).toEqual([
      {
        type: "code",
        value,
        children: [
          { type: "text", value: "a " },
          { type: "link", url: "https://www.e.com/a" },
          { type: "text", value: " " },
          {
            type: "link",
            url: "http://www.e.com",
            children: [{ type: "text", value: "www.e.com" }],
          },
          { type: "text", value: " b" },
        ],
      },
    ]);
  });

  it.each(['<a href="https://e.com/a">', "<b>"])("keeps %j in code as typed", (value) => {
    expect(inline(`\`${value}\``)).toEqual([{ type: "code", value }]);
  });

  it.each(["www.", "http://", "https://"])("doesn't link %j without a host", (start) => {
    expect(inline(`*${start}*`)).toEqual([
      { type: "bold", children: [{ type: "text", value: start }] },
    ]);
    expect(inline(`\`${start}*\``)).toEqual([{ type: "code", value: `${start}*` }]);
  });

  it.each(["http://[::1]:8080/a", "https://ünï.example/a", "http://_x.example.com"])(
    "links %s",
    (url) => {
      expect(inline(url)).toMatchObject([{ type: "link", url }]);
    },
  );

  // extra/section/urls-in-code
  it.each(["https://🍕.example/a", "http://$HOST/a"])("doesn't link %s", (value) => {
    expect(inline(value)).toEqual([{ type: "text", value }]);
    expect(inline(`\`${value}\``)).toEqual([{ type: "code", value }]);
  });

  // extra/section/brackets-in-code
  it.each(["<std::vector>", "Map<string, number>", "<div>", "<a:b>", "<foo|bar>", "<@>"])(
    "keeps %s as typed, in code, a code block and plain text",
    (value) => {
      expect(inline(value)).toEqual([{ type: "text", value }]);
      expect(inline(`\`${value}\``)).toEqual([{ type: "code", value }]);
      expect(inline(`\`\`\`${value}\`\`\``)).toEqual([{ type: "preformatted", value }]);
    },
  );

  // extra/fidelity/text-object/code-line-break
  it("keeps the backticks as typed when a line break comes before the second one", () => {
    const value = "Run `the first line\nand the second line` before the release";
    expect(inline(value)).toEqual([{ type: "text", value }]);
  });

  it("keeps the second backtick out of a URL right before it", () => {
    expect(inline("`see\nhttps://e.com/a`")).toEqual([
      { type: "text", value: "`see\n" },
      {
        type: "link",
        url: "https://e.com/a",
        children: [{ type: "text", value: "https://e.com/a" }],
      },
      { type: "text", value: "`" },
    ]);
  });

  it("reads code on the next line after a backtick that doesn't close on its own", () => {
    expect(inline("a ` b\n`c`")).toEqual([
      { type: "text", value: "a ` b\n" },
      { type: "code", value: "c" },
    ]);
  });

  it("closes bold after a backtick that doesn't close on its line", () => {
    expect(inline("*a ` b*\n`")).toEqual([
      { type: "bold", children: [{ type: "text", value: "a ` b" }] },
      { type: "text", value: "\n`" },
    ]);
  });

  // extra/section/code-block-links
  it("links a bare URL in a code block unless verbatim", () => {
    const value = "a\nhttps://example.com/a\nb";
    expect(inline(`\`\`\`${value}\`\`\``)).toEqual([
      {
        type: "preformatted",
        value,
        children: [
          { type: "text", value: "a\n" },
          {
            type: "link",
            url: "https://example.com/a",
            children: [{ type: "text", value: "https://example.com/a" }],
          },
          { type: "text", value: "\nb" },
        ],
      },
    ]);
    expect(parse(`\`\`\`${value}\`\`\``, { verbatim: true }).children).toEqual([
      { type: "preformatted", value },
    ]);
  });

  // extra/section/url-ends, url-ends-more: `⟦...⟧` marks the link.
  it.each([
    '["⟦https://e.com/a⟧","⟦https://e.com/b⟧"]',
    '{"u":"⟦https://e.com/a⟧","v":1}',
    "['⟦https://e.com/a⟧','⟦https://e.com/b⟧']",
    "{u:⟦https://e.com/a⟧}",
    'fetch("⟦https://e.com/a⟧").then(r)',
    "url(⟦https://e.com/a⟧);",
    "(see ⟦https://e.com/a⟧).",
    "see ⟦https://e.com/a⟧) b",
    "(⟦https://e.com/a(b)⟧)",
    "(⟦https://e.com/a(b)c⟧)",
    '(⟦https://e.com/a",b⟧)',
    '"⟦https://e.com/a⟧"b"',
    "'⟦https://e.com/a⟧'s b'",
    '"see ⟦https://e.com/a⟧"',
    "{see ⟦https://e.com/a⟧} b",
    '"⟦https://e.com/a⟧, b"',
    "“⟦https://e.com/a⟧”",
    "⟦https://e.com/a⟧... b",
    "⟦https://e.com/a⟧?! b",
    "⟦https://e.com/a⟧: b",
    "⟦https://e.com/a;⟧ b",
    "⟦https://e.com/a}⟧, b",
    '⟦https://e.com/a")⟧ b',
    "⟦https://e.com/a),b⟧",
    "⟦https://e.com/a,https://e.com/b⟧",
    '⟦https://e.com/a"b⟧',
    "⟦https://e.com/{id}/b⟧",
    '⟦https://e.com/?a="b"⟧',
    "⟦https://e.com/a⟧\\nb",
    '⟦https://e.com/a\\"b⟧',
    "⟦https://e.com/a⟧… b",
    "⟦https://e.com/a:wave⟧: b",
    "⟦https://e.com⟧,b",
    "⟦https://e.com⟧|b",
    "⟦https://e.com⟧(b)",
    '{"u":"⟦https://e.com⟧"}',
    "⟦https://e.com⟧\\b",
    "⟦https://e.com⟧=b",
    "⟦https://e.com⟧!b",
    "⟦https://e.com⟧? b",
    "⟦https://e.com⟧_ b",
    "⟦https://e.com/⟧ b",
    "⟦https://e.com?a,b⟧",
    '⟦https://e.com#a"b⟧',
    "⟦https://e.com:b⟧",
    "⟦https://e.com;b⟧",
    "⟦https://user:name@example.com/a⟧",
    "⟦http://localhost⟧,b",
    '⟦www.e.com⟧","b',
  ])("ends the link in %s where Slack does, in code and outside it", (marked) => {
    // The parts between the marks: text, link, text, ...
    const parts = marked.split(/[⟦⟧]/);
    const typed = parts.join("");
    const nodes = parts.flatMap((value, i): object[] => {
      const text = { type: "text", value };
      if (i % 2 === 0) return value ? [text] : [];
      const url = value.replace(/^www/, "http://www").replaceAll('"', "%22");
      return [{ type: "link", url, children: [text] }];
    });
    expect(inline(typed)).toEqual(nodes);
    expect(inline(`\`${typed}\``)).toMatchObject([{ type: "code", children: nodes }]);
    expect(inline(`\`\`\`${typed}\`\`\``)).toMatchObject([
      { type: "preformatted", children: nodes },
    ]);
  });

  // extra/section/mention-after-address
  it.each([
    ["<@U0123456789>", { type: "user", id: "U0123456789" }],
    ["<#C0123456789>", { type: "channel", id: "C0123456789" }],
    ["<!here>", { type: "broadcast", range: "here" }],
    [
      "<!date^0^{date_num}|then>",
      { type: "date", timestamp: 0, format: "{date_num}", fallback: "then" },
    ],
  ])("draws %s right after an address, in code and outside it", (markup, node) => {
    for (const url of ["https://e.com/a", "https://e.com"]) {
      const nodes = [{ type: "link", url, children: [{ type: "text", value: url }] }, node];
      expect(inline(url + markup)).toEqual(nodes);
      expect(inline(`\`${url}${markup}\``)).toMatchObject([{ type: "code", children: nodes }]);
    }
  });

  // extra/section/link-schemes
  it.each([
    "<a:b|a label>",
    "<javascript:alert(1)|a label>",
    "<javascript:alert(1)>",
    "<//example.com/a>",
    "</a/b|a label>",
    "<#random|a label>",
  ])("keeps %s as typed, in code and outside it", (value) => {
    expect(inline(value)).toEqual([{ type: "text", value }]);
    expect(inline(`\`${value}\``)).toEqual([{ type: "code", value }]);
  });

  // extra/section/link-schemes
  it.each(["tel:+15555550123", "ftp://example.com/a", "foo://bar", "slack://open"])(
    "links <%s>, with and without a label",
    (url) => {
      expect(inline(`<${url}>`)).toEqual([{ type: "link", url }]);
      expect(inline(`<${url}|a label>`)).toEqual([
        { type: "link", url, children: [{ type: "text", value: "a label" }] },
      ]);
    },
  );

  // extra/section/link-schemes
  it("keeps the label of a command it doesn't know", () => {
    expect(inline("<!doctype|label>")).toEqual([
      { type: "code", value: "<!doctype|label>", isCommand: true },
    ]);
  });

  // extra/section/brackets-in-code
  it("reads <...> in a code block", () => {
    const value = "a <#include>\n<!doctype html>";
    expect(inline(`\`\`\`\n${value}\n\`\`\``)).toEqual([
      {
        type: "preformatted",
        value,
        children: [
          { type: "text", value: "a " },
          { type: "channel", id: "include" },
          { type: "text", value: "\n" },
          { type: "code", value: "<!doctype html>", isCommand: true },
        ],
      },
    ]);
  });

  it("reads mentions, dates and mail links in code", () => {
    const value = "<!here> <@U0123456789> <!date^0^{date}|then> <mailto:a@example.com|mail>";
    expect(inline(`\`${value}\``)).toMatchObject([
      {
        type: "code",
        value,
        children: [
          { type: "broadcast", range: "here" },
          { type: "text", value: " " },
          { type: "user", id: "U0123456789" },
          { type: "text", value: " " },
          { type: "date", timestamp: 0, fallback: "then" },
          { type: "text", value: " " },
          { type: "link", url: "mailto:a@example.com" },
        ],
      },
    ]);
  });

  it("splits code into children that together are its value", () => {
    const parts =
      'https://e.com/a http://[ www. www.e.com &lt; &gt; &amp; & ; > | * _ . , ) ] ( " a'.split(
        " ",
      );
    parts.push(" ");
    // A fixed series of numbers (Park and Miller), so each run reads the same texts.
    let seed = 1;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let linked = 0;
    for (let n = 0; n < 5000; n++) {
      const text = Array.from({ length: 1 + next(8) }, () => parts[next(parts.length)]).join("");
      const [code] = inline(`\`${text}\``);
      if (code?.type !== "code") throw new Error(`no code in ${JSON.stringify(text)}`);
      expect(code.value).toBe(decodeEntities(text));
      if (!code.children) continue;
      linked++;
      const shown = code.children.map((child) =>
        child.type === "link"
          ? // A link shows its `|` as %7C (extra/section/url-ends).
            child.children?.map((c) => "value" in c && c.value.replaceAll("%7C", "|")).join("")
          : "value" in child && child.value,
      );
      expect({ text, shown: shown.join("") }).toEqual({ text, shown: code.value });
    }
    expect(linked).toBeGreaterThan(1000);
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

  // The first is extra/actions/multi-confirm-marks@marks-ask.
  it.each([
    [
      "for <@U0123456789> & <!here>.\nRead https://example.com/plan &amp; <https://example.com|the notes>.",
      "for <@U0123456789> &amp; <!here>.\nRead <https://example.com/plan> &amp; <https://example.com|the notes>.",
    ],
    // extra/actions/multi-confirm-ampersands@marks-ask.
    [
      "Costs & time: <https://example.com/?a=1&b=2>, <https://example.com/?c=3&d=4|plans & costs>, https://example.com/?e=5&f=6, example.com/?g=7&h=8 and ada@example.com.",
      "Costs &amp; time: <https://example.com/?a=1&amp;b=2>, <https://example.com/?c=3&amp;d=4|plans &amp; costs>, <https://example.com/?e=5&amp;f=6>, <http://example.com/?g=7&amp;h=8|example.com/?g=7&amp;h=8> and <mailto:ada@example.com|ada@example.com>.",
    ],
    ["1 < 2 > 0 <std::vector>", "1 &lt; 2 &gt; 0 &lt;std::vector&gt;"],
    ["a@example.com", "<mailto:a@example.com|a@example.com>"],
    ["&lt;https://example.com&gt;", "&lt;https://example.com&gt;"],
  ])("writes %j as Slack stores it", (text, stored) => {
    expect(storeMrkdwn(text)).toBe(stored);
    // What is stored is stored as it is.
    expect(storeMrkdwn(stored)).toBe(stored);
  });

  it("stores a bare URL as typed when verbatim", () => {
    expect(storeMrkdwn("https://example.com", { verbatim: true })).toBe("https://example.com");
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
    "hosts of only marks": (n) => "http://* ".repeat(Math.floor(n / 9)),
    "a long host of only marks": (n) => `http://${"*".repeat(n)}`,
    "backticks that don't close on their line": (n) => "`a\n".repeat(Math.floor(n / 3)),
    "links in code": (n) => `\`${"<http://b>".repeat(Math.floor(n / 10))}\``,
    "unclosed <": (n) => "<".repeat(n),
    "unclosed < in code": (n) => `\`${"<".repeat(n)}\``,
    "escaped < after bare URLs": (n) => "http://a&lt;".repeat(Math.floor(n / 12)),
    "bare URLs after open brackets": (n) => "([{http://b/)]} ".repeat(Math.floor(n / 15)),
    "bare URLs in brackets without spaces": (n) => "(https://e.com/a)".repeat(Math.floor(n / 17)),
    "bare URLs in quotes without spaces": (n) => `"https://e.com/a",`.repeat(Math.floor(n / 18)),
    "bare URLs in brackets between marks": (n) =>
      `*_~${"(https://e.com/a)".repeat(Math.floor(n / 17))}~_*`,
    "bare URLs with a mention after them": (n) => "https://e.com/a<@U1>".repeat(Math.floor(n / 20)),
    "a bare URL with quotes at its end": (n) => `http://a/${`"'`.repeat(n / 2)}`,
    "a bare URL with brackets in it": (n) => `(http://a/${"(".repeat(n / 2)}${")".repeat(n / 2)}`,
    "hosts in brackets without spaces": (n) => "(example.com/a)".repeat(Math.floor(n / 15)),
    dashes: (n) => "-".repeat(n),
    "dashes and dots": (n) => "-.".repeat(n / 2),
    "hosts after unclosed <": (n) => `${"[<aa.com/a]".repeat(Math.floor(n / 11))} >`,
    "hosts after unclosed < in brackets": (n) => `${"(<aa.com/a)".repeat(Math.floor(n / 11))}.>`,
    "a long host without an ending": (n) => "a.".repeat(n / 2),
    "a long host with an ending": (n) => `${"aa.".repeat(Math.floor(n / 3))}com`,
    "hosts between marks": (n) => "_aa.com ".repeat(Math.floor(n / 8)),
    "an email with a long name": (n) => `${"a.".repeat(n / 2)}a@example.com`,
    "emails without an ending": (n) => "'a@".repeat(Math.floor(n / 3)),
    "an email at a long host": (n) => `a@${"a.".repeat(n / 2)}A`,
    "a bare URL with punctuation before its end": (n) => `http://a${"!".repeat(n)}a`,
  };

  it.each(Object.entries(cases))("parses %s in linear time", (_, text) => {
    expectLinearTime((n) => parse(text(n)), 100_000);
    expectLinearTime((n) => parse(text(n), { formatting: false }), 100_000);
    const root = parse(text(100_000));
    expect(root.children.length).toBeGreaterThan(0);
  });
});
