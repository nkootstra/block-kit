import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BlockKitProvider } from "../context";
import { Card } from "./Card";

afterEach(cleanup);

describe("<Card>", () => {
  it("renders title and subtitle", () => {
    const block = {
      type: "card",
      title: { type: "plain_text", text: "Order #1042" },
      subtitle: { type: "plain_text", text: "Ready for review" },
    };
    render(<Card block={block as never} blockId="b1" index={0} />);
    expect(screen.getByText("Order #1042")).toBeTruthy();
    expect(screen.getByText("Ready for review")).toBeTruthy();
  });

  it("renders an image icon when icon.type is image", () => {
    const block = {
      type: "card",
      title: { type: "plain_text", text: "Card" },
      icon: { type: "image", image_url: "https://example.com/icon.png", alt_text: "icon" },
    };
    const { container } = render(<Card block={block as never} blockId="b1" index={0} />);
    const img = container.querySelector("img.sbk-card__icon") as HTMLImageElement;
    expect(img.src).toBe("https://example.com/icon.png");
  });

  // Each name draws its own glyph, so an icon drawn under the wrong name fails. A glyph is told
  // apart by its shapes, in order, and how each is painted, without coordinates. The browser tests
  // (tools/visual, "card slack icon drawings") pin each drawing's extents, edges and paint; the
  // visual comparison in CI is what checks the rendered icons against Slack's screenshots.
  it.each([
    ["rocket", ["g", "path:stroke", "circle:fill", "path:fill"]],
    [
      "calendar",
      ["rect:stroke", "rect:fill", "rect:fill", "rect:fill", "rect:fill", "rect:fill"].concat([
        "rect:fill",
        "rect:fill",
        "rect:fill",
        "rect:fill",
      ]),
    ],
    ["bug", ["path:stroke", "path:fill", "path:stroke"]],
    ["lightbulb", ["path:stroke", "path:stroke"]],
    ["star-filled", ["polygon:fill+stroke"]],
    ["warning", ["path:stroke", "rect:fill", "circle:fill"]],
  ])("draws the %s slack_icon with its own glyph", (name, shapes) => {
    const block = {
      type: "card",
      title: { type: "plain_text", text: "Card" },
      slack_icon: { type: "icon", name },
    };
    const { container } = render(<Card block={block as never} blockId="b1" index={0} />);
    const svg = container.querySelector(".sbk-card__icon--slack svg")!;
    const drawn = [...svg.querySelectorAll("g, path, circle, ellipse, rect, polygon")].map(
      (shape) => {
        const tag = shape.tagName.toLowerCase();
        if (tag === "g") return tag;
        const paint = [
          shape.getAttribute("fill") === "currentColor" ? "fill" : "",
          shape.getAttribute("stroke") === "currentColor" ? "stroke" : "",
        ];
        return `${tag}:${paint.filter(Boolean).join("+")}`;
      },
    );
    expect(drawn).toEqual(shapes);
    // A 24px decoration in Slack's 20-unit icon box, hidden from assistive tech: the card's title
    // names it.
    expect({
      width: svg.getAttribute("width"),
      height: svg.getAttribute("height"),
      viewBox: svg.getAttribute("viewBox"),
      hidden: svg.getAttribute("aria-hidden"),
    }).toEqual({ width: "24", height: "24", viewBox: "0 0 20 20", hidden: "true" });
    expect(container.querySelector(".sbk-card__icon--fallback")).toBeNull();
  });

  // extra/fidelity/card/slack-icons, extra/fidelity/card/slack-icons-more
  it("draws each of Slack's other icons, and only clipboard and copy alike", () => {
    const names = [
      "archive",
      "book",
      "bot",
      "check",
      "clipboard",
      "code",
      "email",
      "file",
      "flag",
      "folder",
      "gear",
      "globe",
      "heart",
      "info",
      "key",
      "link",
      "pin",
      "plus",
      "refresh",
      "sparkle",
      "star",
      "tag",
      "trash",
      "bookmark",
      "call",
      "caret-left",
      "caret-right",
      "comment",
      "compass",
      "copy",
      "cube",
      "download",
      "edit",
      "eye-closed",
      "eye-open",
      "help",
      "image",
      "map",
      "mobile",
      "new-window",
      "refine",
      "save",
      "screen",
      "share",
      "thumbs-down",
      "thumbs-up",
      "upload",
      "user",
    ];
    const drawings = names.map((name) => {
      const block = { type: "card", slack_icon: { type: "icon", name } };
      const { container } = render(<Card block={block as never} blockId="b1" index={0} />);
      return container.querySelector(".sbk-card__icon--slack svg")?.innerHTML ?? `no ${name}`;
    });
    expect(drawings.filter((drawing) => drawing.startsWith("no "))).toEqual([]);
    expect(drawings[names.indexOf("copy")]).toBe(drawings[names.indexOf("clipboard")]);
    expect(new Set(drawings).size).toBe(47);
  });

  it("shows a Slack file as its icon and hero image, from resolvers.slackFile", () => {
    const block = {
      type: "card",
      icon: { type: "image", slack_file: { id: "F0000001" }, alt_text: "icon" },
      hero_image: { type: "image", slack_file: { id: "F0000002" }, alt_text: "hero" },
      title: { type: "plain_text", text: "Title" },
    };
    render(
      <BlockKitProvider
        resolvers={{ slackFile: (file) => ({ url: `https://example.com/${file.id}.png` }) }}
      >
        <Card block={block as never} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(screen.getByAltText<HTMLImageElement>("icon").src).toBe(
      "https://example.com/F0000001.png",
    );
    expect(screen.getByAltText<HTMLImageElement>("hero").src).toBe(
      "https://example.com/F0000002.png",
    );
  });

  it("renders a fallback badge for a slack_icon it has no glyph for", () => {
    const block = {
      type: "card",
      title: { type: "plain_text", text: "Card" },
      slack_icon: { type: "icon", name: "no-such-icon" },
    };
    const { container } = render(<Card block={block as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-card__icon--fallback")).toBeTruthy();
  });

  it("renders the hero image, body and subtext", () => {
    const block = {
      type: "card",
      hero_image: { type: "image", image_url: "https://example.com/hero.jpg", alt_text: "hero" },
      body: { type: "mrkdwn", text: "Body copy" },
      subtext: { type: "plain_text", text: "Fine print" },
    };
    render(<Card block={block as never} blockId="b1" index={0} />);
    expect(screen.getByText("Body copy")).toBeTruthy();
    expect(screen.getByText("Fine print")).toBeTruthy();
  });

  it("renders action elements", () => {
    const block = {
      type: "card",
      title: { type: "plain_text", text: "Card" },
      actions: [{ type: "button", action_id: "view", text: { type: "plain_text", text: "View" } }],
    };
    render(<Card block={block as never} blockId="b1" index={0} />);
    expect(screen.getByText("View")).toBeTruthy();
  });

  it("omits the header section entirely with no icon, title, or subtitle", () => {
    const block = { type: "card", body: { type: "plain_text", text: "Just body" } };
    const { container } = render(<Card block={block as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-card__header")).toBeNull();
  });

  const button = (text: string, style?: string) => ({
    type: "button",
    action_id: text,
    text: { type: "plain_text", text },
    ...(style && { style }),
  });
  const renderActions = (actions: object[]) => {
    const block = { type: "card", title: { type: "plain_text", text: "Card" }, actions };
    const { container } = render(<Card block={block as never} blockId="b1" index={0} />);
    const start = container.querySelector(".sbk-card__actions-start");
    return {
      start: start ? [...start.querySelectorAll("button")].map((b) => b.textContent) : null,
      all: [...container.querySelectorAll(".sbk-card__actions button")].map((b) => b.textContent),
    };
  };

  // Measured in Block Kit Builder: Slack orders a card's buttons danger, default, primary,
  // whatever the payload's order. With three buttons the danger ones get a group on the left.
  it("puts the danger buttons of a three-button card in a group on the left", () => {
    expect(
      renderActions([button("Confirm", "primary"), button("Cancel"), button("Delete", "danger")]),
    ).toEqual({ start: ["Delete"], all: ["Delete", "Cancel", "Confirm"] });
  });

  it("keeps the buttons of a two-button card together, danger first", () => {
    expect(renderActions([button("Confirm", "primary"), button("Delete", "danger")])).toEqual({
      start: null,
      all: ["Delete", "Confirm"],
    });
  });
});
