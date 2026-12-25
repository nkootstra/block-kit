import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "./context";
import { RichText } from "./blocks/RichText";
import { Mrkdwn } from "./Mrkdwn";

describe("<Mrkdwn>", () => {
  it("renders formatting, code and links", () => {
    render(<Mrkdwn text="*bold* `code` <https://slack.com|Slack>" />);
    expect(screen.getByText("bold").tagName).toBe("B");
    expect(screen.getByText("code").className).toBe("sbk-mrkdwn__code");
    expect(screen.getByRole("link", { name: "Slack" }).getAttribute("href")).toBe(
      "https://slack.com",
    );
  });

  // extra/fidelity/confirm/bare-links
  it("links a bare URL in code", () => {
    render(<Mrkdwn text={"`see\nhttps://e.com/a`"} />);
    const link = screen.getByRole("link", { name: "https://e.com/a" });
    expect(link.closest("code")?.textContent).toBe("see https://e.com/a");
  });

  // extra/section/urls-in-code
  it("links <url> and <url|label> in code, without the brackets", () => {
    render(<Mrkdwn text={"`<https://e.com/a> <https://e.com/b|notes>`"} />);
    expect(screen.getByRole("link", { name: "notes" }).getAttribute("href")).toBe(
      "https://e.com/b",
    );
    expect(document.querySelector("code")?.textContent).toBe("https://e.com/a notes");
  });

  // extra/section/urls-in-code
  it("draws a mention in code", () => {
    render(<Mrkdwn text={"`<!here> <b>`"} />);
    expect(screen.getByText("@here").closest("code")?.textContent).toBe("@here <b>");
  });

  // extra/section/url-ends
  it("straightens curly quotes in code only", () => {
    const { container } = render(
      <Mrkdwn text={"“a” `“b”` `“c” https://example.com` ```“d”``` ```“e” <!here>```"} />,
    );
    expect(container.textContent).toBe('“a” "b" "c" https://example.com "d" "e" @here');
  });

  // extra/section/brackets-in-code
  it("draws a command it doesn't know as code, and a channel in a code block", () => {
    const { container } = render(<Mrkdwn text={"<!doctype html> ```a\n<#include>```"} />);
    expect(container.querySelector("code")?.textContent).toBe("<!doctype html>");
    expect(container.querySelector("pre")?.textContent).toBe("a\n#include");
  });

  it("shows the locked pill only for a channel id long enough to be one", () => {
    const { container } = render(
      <Mrkdwn text="<#C0123456789> <#C12345678> <#C1234567> <#G0123456789>" />,
    );
    expect(container.querySelectorAll(".sbk-mention--private")).toHaveLength(3);
    const raw = [...container.querySelectorAll(".sbk-mention--raw")].map((e) => e.textContent);
    expect(raw).toEqual(["#C1234567"]);
  });

  it("draws the shared padlock on an unresolved channel in mrkdwn and rich text", () => {
    const block = {
      type: "rich_text",
      elements: [
        { type: "rich_text_section", elements: [{ type: "channel", channel_id: "C0123456789" }] },
      ],
    };
    const { container } = render(
      <>
        <Mrkdwn text="<#C0123456789>" />
        <RichText block={block as never} blockId="b1" index={0} />
      </>,
    );
    const locks = [...container.querySelectorAll(".sbk-mention--private svg")].map((svg) => ({
      className: svg.getAttribute("class"),
      focusable: svg.getAttribute("focusable"),
      hidden: svg.getAttribute("aria-hidden"),
      viewBox: svg.getAttribute("viewBox"),
      // The padlock's body and shackle, our own drawing in icons/index.tsx.
      shapes: [...svg.querySelectorAll("path, rect, circle")].map(
        (shape) => shape.getAttribute("d") ?? `${shape.tagName} ${shape.getAttribute("x")}`,
      ),
    }));
    const lock = {
      className: "sbk-mention__lock-icon",
      focusable: "false",
      hidden: "true",
      viewBox: "0 0 20 20",
      shapes: ["rect 3.76", "M6.29 8.24V6.03A3.71 3.71 0 0 1 13.71 6.03V8.24"],
    };
    expect(locks).toEqual([lock, lock]);
  });

  it("renders mentions the way Slack shows unresolved ids", () => {
    const { container } = render(<Mrkdwn text="<@U123> <#C123> <!here> <!subteam^S123|@devs>" />);
    // An unresolved inline `<@id>` mention falls back to plain "@id" text (no pill/highlight),
    // unlike a `rich_text` block's structured `user` element (see RichText.test.tsx).
    expect(screen.getByText(/@U123/)).toBeTruthy();
    expect(container.querySelector(".sbk-mention--unresolved")).toBeNull();
    // Slack still draws it in its own `c-member_slug` span, so "Mentions: " and "@U123" are two
    // text runs rather than one (fixtures/message/mrkdwn).
    const slug = container.querySelector(".sbk-mrkdwn__member");
    expect(slug?.tagName).toBe("SPAN");
    expect(slug?.textContent).toBe("@U123");
    expect(slug?.getAttribute("aria-label")).toBeNull();
    // An id too short to be a channel's (Slack's are nine characters or more) is plain "#C123"
    // text in a span of its own, not the locked pill (fixtures/extra/fidelity/mrkdwn-channel/mixed).
    expect(container.querySelector(".sbk-mention--private")).toBeNull();
    expect(container.querySelector(".sbk-mention--raw")?.textContent).toBe("#C123");
    expect(screen.getByText("@here").className).toContain("sbk-mention--broadcast");
    // Subteam mentions show Slack's empty outline for a missing user group even though a `|label`
    // was given (message/mrkdwn).
    const missing = container.querySelector(".sbk-mention--missing");
    expect(missing?.textContent).toBe("");
  });

  it("resolves mentions through the resolvers option", () => {
    render(
      <BlockKitProvider
        resolvers={{
          user: (id) => (id === "U123" ? "Jane" : undefined),
          channel: (id) => (id === "C123" ? "general" : undefined),
          usergroup: (id) => (id === "S123" ? "devs" : undefined),
        }}
      >
        <Mrkdwn text="<@U123> <#C123> <!subteam^S123>" />
      </BlockKitProvider>,
    );
    expect(screen.getByText("@Jane").classList.contains("sbk-mention")).toBe(true);
    expect(screen.getByText("#general")).toBeTruthy();
    expect(screen.getByText("@devs")).toBeTruthy();
  });

  it("renders emoji shortcodes as images, including skin tones", () => {
    render(<Mrkdwn text="hi :wave: :+1::skin-tone-3:" />);
    const wave = screen.getByAltText(":wave:");
    expect(wave.tagName).toBe("IMG");
    expect((wave as HTMLImageElement).src).toContain("1f44b");
    const thumb = screen.getByAltText(":+1::skin-tone-3:");
    expect((thumb as HTMLImageElement).src).toContain("1f44d-1f3fc");
  });

  it("falls back to literal text for an unknown emoji name", () => {
    render(<Mrkdwn text="test :not-a-real-emoji:" />);
    expect(screen.getByText(":not-a-real-emoji:", { exact: false })).toBeTruthy();
  });

  it("formats <!date> in the context's timeZone", () => {
    render(
      <BlockKitProvider timeZone="Europe/Amsterdam">
        <Mrkdwn text="<!date^1392734382^{date_short} at {time}|Feb 18, 2014>" />
      </BlockKitProvider>,
    );
    // 2014-02-18T14:39:42Z is 3:39 PM in Amsterdam (UTC+1, no DST in February).
    expect(screen.getByText("Feb 18, 2014 at 3:39 PM")).toBeTruthy();
  });

  it.each([
    ["isn't a number", "<!date^soon^{date_short}|Feb 18, 2014>"],
    ["is missing", "<!date^^{date_short}|Feb 18, 2014>"],
    ["is out of range", "<!date^99999999999999^{date_short}|Feb 18, 2014>"],
  ])("shows a <!date>'s fallback when its timestamp %s", (_why, text) => {
    const { container } = render(<Mrkdwn text={`Deployed ${text}.`} />);
    expect(container.textContent).toBe("Deployed Feb 18, 2014.");
  });

  it("links a <!date> with a url as Slack's plain date link", () => {
    render(
      <BlockKitProvider timeZone="UTC">
        <Mrkdwn text="<!date^1392734382^{date_short}^https://example.com|Feb 18, 2014>" />
      </BlockKitProvider>,
    );
    const link = screen.getByRole("link", { name: "Feb 18, 2014" });
    expect(link.classList.contains("sbk-link--date")).toBe(true);
  });

  it("is SSR-safe", () => {
    expect(renderToStaticMarkup(<Mrkdwn text={"a\nb"} />)).toBe(
      '<span class="sbk-mrkdwn">a<br/>b</span>',
    );
  });
});

// Slack writes each mention as one text node ("@here", "@U123"); text measured or selected as a
// run must not split after the sigil.
describe("mention text nodes", () => {
  const textNodes = (el: Element) =>
    [...el.querySelectorAll("*"), el].flatMap((n) =>
      [...n.childNodes].filter((c) => c.nodeType === 3 && c.textContent).map((c) => c.textContent),
    );

  it("writes @here, an unresolved @U123, and resolved @name and #name as single text nodes", () => {
    const { container } = render(
      <BlockKitProvider
        resolvers={{ usergroup: () => "eng", channel: () => "general", user: () => undefined }}
      >
        <Mrkdwn text="<!here> <@U123> <!subteam^S1> <#C1>" />
      </BlockKitProvider>,
    );
    const nodes = textNodes(container);
    for (const text of ["@here", "@U123", "@eng", "#general"]) expect(nodes).toContain(text);
  });
});

// extra/fidelity/text-object/escaped-links. A verbatim text differs only in its bare addresses.
describe.each([false, true])("links with escaped characters, verbatim %s", (verbatim) => {
  const link = (text: string) => {
    render(<Mrkdwn text={text} verbatim={verbatim} />);
    return document.querySelector("a")!;
  };
  afterEach(cleanup);

  it.each([
    ["Terms &amp; conditions", "Terms & conditions"],
    ["The &lt;Button&gt; element", "The <Button> element"],
    ["&lt;&lt; Back", "<< Back"],
    ["a &gt; b and more", "a > b and more"],
    ["&amp;lt;escaped twice&amp;gt;", "&lt;escaped twice&gt;"],
  ])("shows the text %s as %s", (text, shown) => {
    const a = link(`<https://example.com/docs|${text}>`);
    expect(a.textContent).toBe(shown);
    expect(a.href).toBe("https://example.com/docs");
    // The text ends with the link: nothing of the markup is left over.
    expect(document.body.textContent).toBe(shown);
  });

  it.each([
    ["https://example.com/search?a=1&amp;b=2", "https://example.com/search?a=1&b=2"],
    ["https://example.com/search?a=1&b=2", "https://example.com/search?a=1&b=2"],
    ["https://example.com/?q=&lt;tag&gt;", "https://example.com/?q=%3Ctag%3E"],
    ["https://example.com/?q=%3Ctag%3E", "https://example.com/?q=%3Ctag%3E"],
  ])("goes from %s to %s", (address, href) => {
    expect(link(`<${address}|Search>`).href).toBe(href);
  });

  it("shows an address without a text of its own unescaped", () => {
    expect(link("<https://example.com/?q=&lt;tag&gt;>").textContent).toBe(
      "https://example.com/?q=<tag>",
    );
  });

  it.each([
    "javascript:alert(1)",
    "javascript:alert(&lt;1&gt;)",
    "java&#115;cript:alert(1)",
    "java&amp;#115;cript:alert(1)",
    "&#106;avascript:alert(1)",
    "&lt;javascript:alert(1)",
    "javascript&colon;alert(1)",
    "javascript&amp;colon;alert(1)",
    "java&#x09;script:alert(1)",
    "data:text/html,&lt;script&gt;alert(1)&lt;/script&gt;",
  ])("has no address to follow for %s", (address) => {
    render(<Mrkdwn text={`<${address}|Open> <${address}>`} verbatim={verbatim} />);
    expect(document.querySelectorAll("a[href]")).toHaveLength(0);
  });
});

// extra/fidelity/text-object/escaped-links
it("links a bare address with an escaped ampersand", () => {
  render(<Mrkdwn text={"https://example.com/search?a=1&amp;b=2"} />);
  const a = screen.getByRole<HTMLAnchorElement>("link");
  expect([a.href, a.textContent]).toEqual([
    "https://example.com/search?a=1&b=2",
    "https://example.com/search?a=1&b=2",
  ]);
});

// Slack draws the card on every link, also one a browser doesn't follow (extra/section/link-schemes).
describe("the card on a link with a scheme that isn't followed", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  /** The address on the card that opens with the pointer on the text's only link. */
  const pointAt = (text: string) => {
    render(<Mrkdwn text={text} />);
    const link = document.querySelector(".sbk-link");
    if (link) fireEvent.mouseEnter(link);
    act(() => void vi.advanceTimersByTime(1000));
    return document.querySelector(".sbk-link-card__url")?.textContent;
  };
  const written = (address: string) => [
    `<${address}>`,
    `<${address}|Open>`,
    `\`<${address}>\``,
    `\`<${address}|Open>\``,
  ];

  it.each(written("ftp://example.com/a"))("shows the address of %s", (text) => {
    expect(pointAt(text)).toBe("ftp://example.com/a");
  });

  it.each(["<foo://bar>", "<foo://bar|Open>"])("shows the address of %s", (text) => {
    expect(pointAt(text)).toBe("foo://bar");
  });

  it("opens nothing, from the link or the card", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    pointAt("<ftp://example.com/a|Open>");
    expect(screen.getByText("Open").hasAttribute("href")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Open in new tab" }));
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it.each(
    [
      "javascript://example.com/%0aalert(1)",
      "JavaScript://example.com/%0aalert(1)",
      "javascript:alert(1)",
      " javascript://example.com/",
      "java script://example.com/",
      "\tjavascript://example.com/",
      "java\tscript://example.com/",
      "java\nscript://example.com/",
      "\u0001javascript://example.com/",
      "java\u0000script://example.com/",
      "java&#115;cript://example.com/",
      "&#106;avascript://example.com/",
      "javascript&colon;//example.com/",
      "java&#x09;script://example.com/",
      "data://text/html,x",
      "DATA://text/html,x",
      "vbscript://example.com/",
      "VBScript://example.com/",
    ].flatMap(written),
  )("shows no card for %j", (text) => {
    expect(pointAt(text)).toBeUndefined();
    expect(document.querySelector("a[href]")).toBeNull();
  });
});
