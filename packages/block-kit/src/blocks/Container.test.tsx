import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "../context";
import { Container } from "./Container";

afterEach(cleanup);

function richText(text: string) {
  return {
    type: "rich_text",
    elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }],
  };
}

/** extra/fidelity/container/rich-text-title */
const RELEASE_TITLE = {
  type: "rich_text",
  elements: [
    {
      type: "rich_text_section",
      elements: [
        { type: "text", text: "Release " },
        { type: "text", text: "4.2", style: { bold: true } },
        { type: "text", text: " " },
        { type: "emoji", name: "rocket" },
      ],
    },
  ],
};

describe("<Container>", () => {
  it("renders title, subtitle and child blocks", () => {
    const block = {
      type: "container",
      title: { type: "plain_text", text: "Getting Started" },
      subtitle: { type: "plain_text", text: "A quick tour" },
      child_blocks: [richText("Body content")],
    };
    render(<Container block={block as never} blockId="b1" index={0} />);
    expect(screen.getByText("Getting Started")).toBeTruthy();
    expect(screen.getByText("A quick tour")).toBeTruthy();
    expect(screen.getByText("Body content")).toBeTruthy();
  });

  // extra/fidelity/container/images
  it("shows the title of an image in it, without the caret", () => {
    const block = {
      type: "container",
      title: { type: "plain_text", text: "Pets" },
      child_blocks: [
        {
          type: "image",
          image_url: "https://example.com/bot.png",
          alt_text: "A bot",
          title: { type: "plain_text", text: "Mascot" },
        },
      ],
    };
    render(<Container block={block as never} blockId="b1" index={0} />);
    expect(screen.getByText("Mascot")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Image preview" })).toBeNull();
  });

  it("draws a rich text title with its bold text and emoji", () => {
    const block = {
      type: "container",
      rich_text_title: RELEASE_TITLE,
      child_blocks: [richText("Body content")],
    };
    render(<Container block={block as never} blockId="b1" index={0} />);
    expect(screen.getByText("4.2").tagName).toBe("B");
    expect(screen.getByRole("img", { name: "rocket emoji" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Release 4.2 :rocket:" })).toBeTruthy();
  });

  it("shows the rich text title when the block has both titles", () => {
    const block = {
      type: "container",
      title: { type: "plain_text", text: "Plain title" },
      rich_text_title: RELEASE_TITLE,
      child_blocks: [],
    };
    render(<Container block={block as never} blockId="b1" index={0} />);
    expect(screen.getByText("4.2")).toBeTruthy();
    expect(screen.queryByText("Plain title")).toBeNull();
  });

  it("names a collapsible container's button by its rich text title", () => {
    const block = {
      type: "container",
      rich_text_title: richText("Release notes"),
      is_collapsible: true,
      child_blocks: [],
    };
    render(<Container block={block as never} blockId="b1" index={0} />);
    expect(screen.getByRole("button", { name: "Release notes" })).toBeTruthy();
  });

  it.each([
    ["isn't an object", "Release"],
    ["is empty", {}],
    ["has no elements", { type: "rich_text", elements: [] }],
    ["has only spaces", richText("  ")],
    ["is a plain_text object", { type: "plain_text", text: "Release" }],
  ])("falls back to the plain title when rich_text_title %s", (_, rich_text_title) => {
    const block = {
      type: "container",
      title: { type: "plain_text", text: "Plain title" },
      rich_text_title,
      is_collapsible: true,
      child_blocks: [],
    };
    render(<Container block={block as never} blockId="b1" index={0} />);
    expect(screen.getByRole("button", { name: "Plain title" })).toBeTruthy();
  });

  const titled = (sections: object[][]) => ({
    type: "container",
    rich_text_title: {
      type: "rich_text",
      elements: sections.map((elements) => ({ type: "rich_text_section", elements })),
    },
    child_blocks: [],
  });

  it.each([
    [{ type: "link", url: "https://example.com" }, "For https://example.com"],
    [{ type: "link", url: "https://example.com", text: "the notes" }, "For the notes"],
    [{ type: "broadcast", range: "here" }, "For @here"],
    [{ type: "user", user_id: "U0123456789" }, "For @Ada"],
    [{ type: "usergroup", usergroup_id: "S0123456789" }, "For @editors"],
    [{ type: "channel", channel_id: "C0123456789" }, "For #general"],
    [{ type: "channel", channel_id: "C0000000000" }, "For Private channel"],
    [{ type: "channel", channel_id: "C1" }, "For #C1"],
    [
      { type: "date", timestamp: 1720710212, format: "{date_num}", fallback: "July" },
      "For 2024-07-11",
    ],
    [{ type: "date", timestamp: "soon", format: "{date_num}", fallback: "July" }, "For July"],
    [{ type: "color", value: "#1264a3" }, "For #1264a3"],
    [{ type: "file", file_id: "F0123456789" }, "For Hidden file"],
    [{ type: "emoji", name: "rocket" }, "For :rocket:"],
    [{ type: "emoji" }, "For"],
  ])("names the container by what a title shows for %j", (element, name) => {
    render(
      <BlockKitProvider
        timeZone="UTC"
        resolvers={{
          user: (id) => (id === "U0123456789" ? "Ada" : undefined),
          usergroup: () => "editors",
          channel: (id) => (id === "C0123456789" ? "general" : undefined),
        }}
      >
        <Container
          block={titled([[{ type: "text", text: "For " }, element]]) as never}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    expect(screen.getByRole("group").getAttribute("aria-label")).toBe(name);
  });

  it("names the container by the items of a list in its title", () => {
    const item = (text: string) => ({
      type: "rich_text_section",
      elements: [{ type: "text", text }],
    });
    const block = {
      type: "container",
      rich_text_title: {
        type: "rich_text",
        elements: [
          { type: "rich_text_list", style: "bullet", elements: [item("One"), item("Two")] },
        ],
      },
      child_blocks: [],
    };
    render(<Container block={block as never} blockId="b1" index={0} />);
    expect(screen.getByRole("group", { name: "One Two" })).toBeTruthy();
  });

  it("puts a space between the sections of a title, shown and in the name", () => {
    const text = (value: string) => [{ type: "text", text: value }];
    const block = titled([text("First"), text("Second")]);
    render(<Container block={block as never} blockId="b1" index={0} />);
    expect(screen.getByRole("group", { name: "First Second" }).textContent).toBe("First Second");
  });

  it("shows no icon for a Slack file, also when the app can resolve it", () => {
    const block = {
      type: "container",
      title: { type: "plain_text", text: "Title" },
      icon: { type: "image", slack_file: { id: "F0000001" }, alt_text: "A beagle" },
      child_blocks: [],
    };
    render(
      <BlockKitProvider resolvers={{ slackFile: () => ({ url: "https://example.com/a.png" }) }}>
        <Container block={block as never} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(screen.getByText("Title")).toBeTruthy();
    expect(screen.queryByAltText("A beagle")).toBeNull();
  });

  it("shows an icon with an image_url", () => {
    const block = {
      type: "container",
      icon: { type: "image", image_url: "https://example.com/a.png", alt_text: "A beagle" },
      child_blocks: [],
    };
    render(<Container block={block as never} blockId="b1" index={0} />);
    expect(screen.getByAltText<HTMLImageElement>("A beagle").src).toBe("https://example.com/a.png");
  });

  it("defaults to the standard width modifier", () => {
    const block = { type: "container", child_blocks: [] };
    const { container } = render(<Container block={block as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-container--standard")).toBeTruthy();
  });

  it("applies the full width modifier", () => {
    const block = { type: "container", width: "full", child_blocks: [] };
    const { container } = render(<Container block={block as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-container--full")).toBeTruthy();
  });

  it("applies the narrow and wide modifiers, falling back to standard for unknown widths", () => {
    for (const [width, modifier] of [
      ["narrow", "narrow"],
      ["wide", "wide"],
      ["huge", "standard"],
    ]) {
      const block = { type: "container", width, child_blocks: [] };
      const { container } = render(<Container block={block as never} blockId="b1" index={0} />);
      expect(container.querySelector(`.sbk-container--${modifier}`)).toBeTruthy();
    }
  });

  it("is not collapsible by default: body always renders, no button", () => {
    const block = {
      type: "container",
      title: { type: "plain_text", text: "Title" },
      child_blocks: [richText("Always visible")],
    };
    render(<Container block={block as never} blockId="b1" index={0} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Always visible")).toBeTruthy();
  });

  it("toggles collapsed state via the header button when is_collapsible is true", () => {
    const block = {
      type: "container",
      title: { type: "plain_text", text: "Title" },
      is_collapsible: true,
      child_blocks: [richText("Hideable content")],
    };
    render(<Container block={block as never} blockId="b1" index={0} />);
    const button = screen.getByRole("button");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Hideable content")).toBeTruthy();

    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Hideable content")).toBeNull();
  });

  it("keeps the content on screen while it animates shut, like Slack's height transition", () => {
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = ".sbk-container__collapse { transition-duration: 0.16s; }";
    // jsdom lays nothing out, and content without a height has nothing to slide.
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(120);
    try {
      const block = {
        type: "container",
        title: { type: "plain_text", text: "Title" },
        is_collapsible: true,
        child_blocks: [richText("Sliding content")],
      };
      render(<Container block={block as never} blockId="b1" index={0} />);
      fireEvent.click(screen.getByRole("button"));
      const body = screen.getByText("Sliding content").closest(".sbk-collapse")!;
      expect(body).toBeTruthy();
      fireEvent.transitionEnd(body, { propertyName: "height" });
      expect(screen.queryByText("Sliding content")).toBeNull();
    } finally {
      height.mockRestore();
      style.remove();
    }
  });

  it("starts collapsed when default_collapsed is true", () => {
    const block = {
      type: "container",
      title: { type: "plain_text", text: "Title" },
      is_collapsible: true,
      default_collapsed: true,
      child_blocks: [richText("Hidden at first")],
    };
    render(<Container block={block as never} blockId="b1" index={0} />);
    expect(screen.queryByText("Hidden at first")).toBeNull();
    expect(screen.getByRole("button").getAttribute("aria-expanded")).toBe("false");
  });

  it("applies the header divider modifier class", () => {
    const block = {
      type: "container",
      title: { type: "plain_text", text: "Title" },
      has_header_divider: true,
      child_blocks: [],
    };
    const { container } = render(<Container block={block as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-container__header--divider")).toBeTruthy();
  });

  it("rings a focused collapsible header with the shared focus ring, not the browser outline", () => {
    // jsdom doesn't apply :focus-visible styles, so read the rule Slack's ring comes from
    // (catalog/container/collapsible@focus-collapse-1).
    const css = readFileSync(join(__dirname, "Container.css"), "utf8");
    const rule = css.match(/\.sbk-container__header--button:focus-visible\s*\{([^}]*)\}/)?.[1];
    expect(rule).toContain("outline: none");
    expect(rule).toContain("border-radius: 8px");
    expect(rule).toContain("box-shadow: var(--sbk-focus-shadow)");
  });
});
