import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "./context";
import { HoverCard } from "./HoverCard";
import { Message } from "./Message";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const card = () => document.querySelector(".sbk-hover-card");

describe("<HoverCard>", () => {
  it("shows after a short hover delay, describes its anchor and hides on leave", () => {
    render(
      <HoverCard content="About this">
        <span>anchor</span>
      </HoverCard>,
    );
    const anchor = screen.getByText("anchor");
    fireEvent.mouseEnter(anchor);
    expect(card()).toBeNull();
    act(() => vi.advanceTimersByTime(300));
    expect(card()?.textContent).toBe("About this");
    expect(anchor.getAttribute("aria-describedby")).toBe(card()?.id);
    fireEvent.mouseLeave(anchor);
    act(() => vi.advanceTimersByTime(150));
    expect(card()).toBeNull();
    expect(anchor.hasAttribute("aria-describedby")).toBe(false);
  });

  it("stays open while the pointer moves into the card", () => {
    render(
      <HoverCard content="About this">
        <span>anchor</span>
      </HoverCard>,
    );
    const anchor = screen.getByText("anchor");
    fireEvent.mouseEnter(anchor);
    act(() => vi.advanceTimersByTime(300));
    fireEvent.mouseLeave(anchor);
    fireEvent.mouseEnter(card()!);
    act(() => vi.advanceTimersByTime(500));
    expect(card()).not.toBeNull();
    fireEvent.mouseLeave(card()!);
    act(() => vi.advanceTimersByTime(150));
    expect(card()).toBeNull();
  });

  it("closes on Escape and never takes focus", () => {
    render(
      <HoverCard content="About this">
        <span>anchor</span>
      </HoverCard>,
    );
    fireEvent.mouseEnter(screen.getByText("anchor"));
    act(() => vi.advanceTimersByTime(300));
    expect(card()?.contains(document.activeElement)).toBe(false);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(card()).toBeNull();
  });

  it("takes Escape before a modal around it sees the key", () => {
    const taken: boolean[] = [];
    render(
      <div role="presentation" onKeyDown={(e) => taken.push(e.defaultPrevented)}>
        <HoverCard content="About this">
          <span>anchor</span>
        </HoverCard>
      </div>,
    );
    const anchor = screen.getByText("anchor");
    fireEvent.mouseEnter(anchor);
    act(() => vi.advanceTimersByTime(300));
    fireEvent.keyDown(anchor, { key: "Escape" });
    fireEvent.keyDown(anchor, { key: "Escape" });
    expect(taken).toEqual([true, false]);
  });

  // extra/fidelity/context/many-items@tab-link-1: Slack shows no card after a click on a link,
  // though the pointer rests on it.
  it("shows no card once its anchor is clicked", () => {
    render(
      <HoverCard content="About this">
        <span>anchor</span>
      </HoverCard>,
    );
    const anchor = screen.getByText("anchor");
    fireEvent.mouseEnter(anchor);
    fireEvent.click(anchor);
    act(() => vi.advanceTimersByTime(500));
    expect(card()).toBeNull();
    // An open card closes on the click too.
    fireEvent.mouseLeave(anchor);
    fireEvent.mouseEnter(anchor);
    act(() => vi.advanceTimersByTime(300));
    expect(card()).not.toBeNull();
    fireEvent.click(anchor);
    expect(card()).toBeNull();
  });

  // Anchors and cards as the Builder drew them: `catalog/card-and-carousel/card-image-and-text@hover-link-1`
  // (recaptured December 2026) puts a 280px card at 21px over a link at 119.421875 and 82.296875 wide,
  // where rounding the link's left edge and half width apart would give 20; `message/mrkdwn@hover-link-1`
  // puts one at 153 over a link at 281.3125 and 23.140625 wide.
  it.each([
    ["a link in a card", 119.421875, 82.296875, 21],
    ["a link in a message", 281.3125, 23.140625, 153],
  ])("centres a 280px card on %s by rounding its centre once", (_, x, width, left) => {
    const rect = (x: number, y: number, width: number, height: number) =>
      ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("sbk-hover-card")
        ? rect(0, 0, 280, 90.5)
        : rect(x, 272, width, 18);
    });
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(512);
    render(
      <HoverCard content="About this">
        <span>anchor</span>
      </HoverCard>,
    );
    fireEvent.mouseEnter(screen.getByText("anchor"));
    act(() => vi.advanceTimersByTime(300));
    const layer = card()?.parentElement as HTMLElement;
    expect(layer.style.left).toBe(`${left}px`);
    vi.restoreAllMocks();
  });

  it("places a card lined up with its anchor's left edge, 12px above it", () => {
    const rect = (x: number, y: number, width: number, height: number) =>
      ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("sbk-hover-card")
        ? rect(0, 0, 340, 91.5)
        : rect(141.78125, 103.5, 129.265625, 20);
    });
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(512);
    render(
      <HoverCard content="About this" align="start">
        <span>anchor</span>
      </HoverCard>,
    );
    fireEvent.mouseEnter(screen.getByText("anchor"));
    act(() => vi.advanceTimersByTime(300));
    const layer = card()?.parentElement as HTMLElement;
    expect([layer.style.left, layer.style.top]).toEqual(["142px", "0px"]);
    vi.restoreAllMocks();
  });

  it("explains a channel mention it can't resolve, as Slack's hover card does", () => {
    render(
      <Message
        blocks={[
          {
            type: "rich_text",
            elements: [
              {
                type: "rich_text_section",
                elements: [{ type: "channel", channel_id: "C0123456789" }],
              },
            ],
          },
        ]}
      />,
    );
    const pill = screen.getByText("Private channel");
    fireEvent.mouseEnter(pill);
    act(() => vi.advanceTimersByTime(300));
    expect(card()?.textContent).toMatch(/^You don’t have access to this channel/);
    expect(card()?.className).toContain("sbk-hover-card--channel");
    expect(pill.getAttribute("aria-describedby")).toBe(card()?.id);
  });

  it("explains a message mention it can't open, as Slack's hover card does", () => {
    render(
      <Message
        blocks={[
          {
            type: "rich_text",
            elements: [
              {
                type: "rich_text_section",
                elements: [
                  {
                    type: "message_mention",
                    channel_id: "C0123456789",
                    message_ts: "1767261600.000100",
                  },
                ],
              },
            ],
          },
        ]}
      />,
    );
    const slug = screen.getByText("Private message").closest(".sbk-rich-text__slug") as HTMLElement;
    fireEvent.mouseEnter(slug);
    act(() => vi.advanceTimersByTime(300));
    expect(card()?.textContent).toBe(
      "You don’t have access to this message (it may be private, in a workspace you’re not a part of, or deleted)",
    );
    expect(card()?.className).toContain("sbk-hover-card--message");
    expect(slug.getAttribute("aria-describedby")).toBe(card()?.id);
  });

  it("places a message mention's card from the mention's left edge, as Slack does", () => {
    // extra/fidelity/rich-text-message-mention/default@hover-entity-1: Slack's card at x 72 over
    // a mention at x 71.78. Centred, it would sit at 37px here.
    const rect = (x: number, y: number, width: number, height: number) =>
      ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("sbk-hover-card")
        ? rect(0, 0, 340, 91.5)
        : rect(141.78125, 103.5, 129.265625, 20);
    });
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(512);
    render(
      <Message
        blocks={[
          {
            type: "rich_text",
            elements: [
              {
                type: "rich_text_section",
                elements: [
                  {
                    type: "message_mention",
                    channel_id: "C0123456789",
                    message_ts: "1767261600.000100",
                  },
                ],
              },
            ],
          },
        ]}
      />,
    );
    fireEvent.mouseEnter(screen.getByText("Private message").closest(".sbk-rich-text__slug")!);
    act(() => vi.advanceTimersByTime(300));
    expect((card()!.parentElement as HTMLElement).style.left).toBe("142px");
    vi.restoreAllMocks();
  });

  it("shows a mrkdwn link's URL with buttons to open and copy it", () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    render(
      <Message
        blocks={[
          { type: "section", text: { type: "mrkdwn", text: "Photo by <http://google.com|Ada>" } },
        ]}
      />,
    );
    const link = screen.getByRole("link", { name: "Ada" });
    fireEvent.mouseEnter(link);
    act(() => vi.advanceTimersByTime(300));
    expect(card()?.querySelector(".sbk-link-card__url")?.textContent).toBe("http://google.com");
    expect(card()?.textContent).toContain("Link");
    // The card is for the pointer, which it never takes focus from: Tab passes its buttons by.
    for (const name of ["Open in new tab", "Copy link"])
      expect(screen.getByRole("button", { name }).tabIndex).toBe(-1);
    // The card has controls of its own, so it doesn't describe the link.
    expect(link.hasAttribute("aria-describedby")).toBe(false);
    expect(link.parentElement?.hasAttribute("aria-describedby")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith("http://google.com");
    fireEvent.click(screen.getByRole("button", { name: "Open in new tab" }));
    expect(open).toHaveBeenCalledWith("http://google.com", "_blank", "noopener,noreferrer");
    open.mockRestore();
  });

  describe("after a press on the address, which takes the focus from a field", () => {
    const pressAddress = () => {
      render(
        <>
          <input aria-label="Reply" />
          <Message
            blocks={[
              { type: "section", text: { type: "mrkdwn", text: "By <https://example.com|Ada>" } },
            ]}
          />
        </>,
      );
      const field = screen.getByRole("textbox", { name: "Reply" });
      field.focus();
      fireEvent.mouseEnter(screen.getByRole("link", { name: "Ada" }));
      act(() => vi.advanceTimersByTime(300));
      fireEvent.mouseDown(document.querySelector(".sbk-link-card__url")!);
      field.blur();
      return field;
    };

    it("gives the focus back when the card closes", () => {
      const field = pressAddress();
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(card()).toBeNull();
      expect(document.activeElement).toBe(field);
    });

    it("leaves the focus alone when the last press was outside the card", () => {
      pressAddress();
      fireEvent.mouseDown(document.body);
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(card()).toBeNull();
      expect(document.activeElement).toBe(document.body);
    });
  });

  // catalog/agents/task-card@link-card and @source-card
  it("shows the card on a link in a task card's details, but not on a source", () => {
    const url = "https://example.com/steps";
    render(
      <Message
        blocks={[
          {
            type: "task_card",
            task_id: "t",
            title: "Fetch",
            details: {
              type: "rich_text",
              elements: [
                { type: "rich_text_section", elements: [{ type: "link", url, text: "Steps" }] },
              ],
            },
            sources: [{ type: "url", url, text: "Source" }],
          },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Fetch" }));
    const rest = (name: string) => {
      const link = screen.getByRole("link", { name });
      fireEvent.mouseEnter(link.parentElement!);
      fireEvent.mouseEnter(link);
      act(() => vi.advanceTimersByTime(300));
    };
    rest("Source");
    expect(card()).toBeNull();
    rest("Steps");
    expect(card()?.querySelector(".sbk-link-card__url")?.textContent).toBe(url);
  });

  it("shows the card on a rich text link too", () => {
    render(
      <Message
        blocks={[
          {
            type: "rich_text",
            elements: [
              {
                type: "rich_text_section",
                elements: [{ type: "link", url: "https://example.com/docs", text: "docs" }],
              },
            ],
          },
        ]}
      />,
    );
    fireEvent.mouseEnter(screen.getByRole("link", { name: "docs" }));
    act(() => vi.advanceTimersByTime(300));
    expect(card()?.querySelector(".sbk-link-card__url")?.textContent).toBe(
      "https://example.com/docs",
    );
  });

  it("shows the card on a link to a phone number", () => {
    render(<Message blocks={[{ type: "markdown", text: "[call us](tel:+15550100)" }]} />);
    fireEvent.mouseEnter(screen.getByRole("link", { name: "call us" }));
    act(() => vi.advanceTimersByTime(300));
    expect(card()?.querySelector(".sbk-link-card__url")?.textContent).toBe("tel:+15550100");
  });

  // `safeUrl` reads a no-break space as part of the address, so the link is a relative URL. Without
  // that space the card would show, and copy, another address than the link has.
  it.each([
    ["\u00a0javascript://x", "\u00a0javascript://x"],
    ["\ufeffjavascript://x", "\ufeffjavascript://x"],
    ["\u2028javascript://x", "\u2028javascript://x"],
    ["https://example.com/\u00a0", "https://example.com/\u00a0"],
    [" \u0001\thttps://example.com/a b\n ", "https://example.com/a b"],
  ])("shows and copies %j as the link has it", (url, shown) => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(
      <Message
        blocks={[
          {
            type: "rich_text",
            elements: [
              { type: "rich_text_section", elements: [{ type: "link", url, text: "Open" }] },
            ],
          },
        ]}
      />,
    );
    fireEvent.mouseEnter(screen.getByText("Open"));
    act(() => vi.advanceTimersByTime(300));
    expect(card()?.querySelector(".sbk-link-card__url")?.textContent).toBe(shown);
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith(shown);
  });

  it("gives a link it won't follow no card", () => {
    render(
      <Message
        blocks={[
          {
            type: "rich_text",
            elements: [
              {
                type: "rich_text_section",
                elements: [{ type: "link", url: "javascript:alert(1)", text: "unsafe" }],
              },
            ],
          },
        ]}
      />,
    );
    fireEvent.mouseEnter(screen.getByText("unsafe"));
    act(() => vi.advanceTimersByTime(300));
    expect(card()).toBeNull();
  });

  it("names a user mention it can't resolve as private in a tooltip", () => {
    render(
      <Message
        blocks={[
          {
            type: "rich_text",
            elements: [
              {
                type: "rich_text_section",
                elements: [{ type: "user", user_id: "U0123456789" }],
              },
            ],
          },
        ]}
      />,
    );
    fireEvent.mouseEnter(document.querySelector(".sbk-mention--unresolved")!);
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByRole("tooltip").textContent).toBe("Private user info");
  });

  it("names a user mention the resolver doesn't know as private in a tooltip", () => {
    render(
      <BlockKitProvider resolvers={{ user: () => undefined }}>
        <Message
          blocks={[
            {
              type: "rich_text",
              elements: [
                {
                  type: "rich_text_section",
                  elements: [{ type: "user", user_id: "U0123456789" }],
                },
              ],
            },
          ]}
        />
      </BlockKitProvider>,
    );
    fireEvent.mouseEnter(document.querySelector(".sbk-mention--missing")!);
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByRole("tooltip").textContent).toBe("Private user info");
  });

  it("calls a user group mention it can't resolve unavailable in a tooltip", () => {
    // extra/fidelity/rich-text-rich-text-list/many-items@hover-mention-2
    const { container } = render(
      <Message
        blocks={[
          {
            type: "rich_text",
            elements: [
              {
                type: "rich_text_section",
                elements: [{ type: "usergroup", usergroup_id: "S0123456789" }],
              },
            ],
          },
          { type: "section", text: { type: "mrkdwn", text: "<!subteam^S0123456789|@devs>" } },
        ]}
      />,
    );
    const outlines = container.querySelectorAll(".sbk-mention--missing");
    expect(outlines).toHaveLength(2);
    for (const outline of outlines) {
      expect(outline.getAttribute("aria-label")).toBe("Unavailable user group");
      fireEvent.mouseEnter(outline);
      act(() => vi.advanceTimersByTime(300));
      expect(screen.getByRole("tooltip").textContent).toBe("Unavailable user group info");
      fireEvent.mouseLeave(outline);
      act(() => vi.advanceTimersByTime(300));
    }
  });
});
