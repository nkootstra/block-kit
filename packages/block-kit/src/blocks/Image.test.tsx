import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Blocks } from "../Blocks";
import { BlockKitProvider, type Resolvers } from "../context";
import { ImageElement } from "../elements/ImageElement";
import { HomeTab } from "../surfaces/HomeTab";
import { Modal } from "../surfaces/Modal";
import { Container } from "./Container";
import { Image } from "./Image";
import { Video } from "./Video";

afterEach(cleanup);

describe("<Image>", () => {
  it("renders the image with alt text", () => {
    const block = {
      type: "image",
      image_url: "https://example.com/a.png",
      alt_text: "a widget",
    };
    const { container } = render(<Image block={block as never} blockId="b1" index={0} />);
    const img = container.querySelector("img.sbk-image__img") as HTMLImageElement;
    expect(img.src).toBe("https://example.com/a.png");
    expect(img.alt).toBe("a widget");
  });

  it("paints the image as the frame's background, like Slack, so downscaled photos resample identically", () => {
    const block = {
      type: "image",
      image_url: "https://example.com/a.png",
      alt_text: "a widget",
    };
    const { container } = render(<Image block={block as never} blockId="b1" index={0} />);
    const frame = container.querySelector(".sbk-image__frame") as HTMLElement;
    expect(frame.style.backgroundImage).toBe('url("https://example.com/a.png")');
  });

  it("shows the title text plus an always-present expand caret", () => {
    const block = {
      type: "image",
      title: { type: "plain_text", text: "I love tacos" },
      image_url: "https://example.com/a.png",
      alt_text: "tacos",
    };
    const { container } = render(<Image block={block as never} blockId="b1" index={0} />);
    expect(screen.getByText("I love tacos")).toBeTruthy();
    expect(container.querySelector(".sbk-image__caret")).toBeTruthy();
  });

  it("still shows the caret row when there is no title", () => {
    const block = {
      type: "image",
      image_url: "https://example.com/a.png",
      alt_text: "tacos",
    };
    const { container } = render(<Image block={block as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-image__title")).toBeTruthy();
    expect(container.querySelector(".sbk-image__caret")).toBeTruthy();
    expect(container.querySelector(".sbk-image__title-text")).toBeNull();
  });

  it("hides the image when its caret is pressed and shows it again on a second press, like Slack", () => {
    const block = {
      type: "image",
      title: { type: "plain_text", text: "I love tacos" },
      image_url: "https://example.com/a.png",
      alt_text: "tacos",
    };
    const { container } = render(<Image block={block as never} blockId="b1" index={0} />);
    const toggle = screen.getByRole("button", { name: "Image preview" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".sbk-image__frame")).toBeNull();
    expect(screen.getByText("I love tacos")).toBeTruthy();

    fireEvent.click(toggle);
    expect(container.querySelector("img.sbk-image__img")).toBeTruthy();
  });

  // Since 18 December 2026 Slack names the caret "Image preview" in a tooltip, after the pointer
  // rests on it, instead of the browser's own Collapse / Expand title (catalog/image/title@toggle-expand-1).
  it("names the caret Image preview in Slack's tooltip once the pointer rests on it", () => {
    vi.useFakeTimers();
    try {
      const block = { type: "image", image_url: "https://example.com/a.png", alt_text: "tacos" };
      render(<Image block={block as never} blockId="b1" index={0} />);
      const toggle = screen.getByRole("button", { name: "Image preview" });
      fireEvent.mouseEnter(toggle);
      act(() => vi.advanceTimersByTime(300));
      expect(screen.getByRole("tooltip").textContent).toBe("Image preview");
      expect(toggle.hasAttribute("title")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("names the caret Image preview in Slack's tooltip as soon as the keyboard focuses it", () => {
    const block = { type: "image", image_url: "https://example.com/a.png", alt_text: "tacos" };
    render(<Image block={block as never} blockId="b1" index={0} />);
    const toggle = screen.getByRole("button", { name: "Image preview" });
    act(() => toggle.focus());
    expect(screen.getByRole("tooltip").textContent).toBe("Image preview");
    act(() => toggle.blur());
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("points the caret right while the image is hidden", () => {
    const block = { type: "image", image_url: "https://example.com/a.png", alt_text: "tacos" };
    const { container } = render(<Image block={block as never} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button", { name: "Image preview" }));
    expect(container.querySelector(".sbk-image__caret--collapsed")).toBeTruthy();
  });

  it("falls back to a placeholder for a slack_file image with no resolvable URL", () => {
    const block = {
      type: "image",
      slack_file: { id: "F123" },
      alt_text: "a shared file",
    };
    const { container } = render(<Image block={block as never} blockId="b1" index={0} />);
    expect(container.querySelector("img")).toBeNull();
    const fallback = container.querySelector(".sbk-image__fallback") as HTMLElement;
    expect(fallback.getAttribute("aria-label")).toBe("a shared file");
    expect(container.querySelector(".sbk-image__title")).toBeNull();
  });

  it.each(["https://example.com/a.png", "data:image/png;base64,iVBORw0KGgo="])(
    "links Open in new window to the image (%s)",
    (image_url) => {
      const block = { type: "image", image_url, alt_text: "a widget" };
      render(<Image block={block as never} blockId="b1" index={0} />);
      const action = screen.getByRole("link", { name: "Open in new window" });
      expect(action.getAttribute("href")).toBe(image_url);
      expect(action.getAttribute("target")).toBe("_blank");
    },
  );

  // A blob: document has the origin of the page that made it, so opened in a tab it could run script there.
  it.each([
    ["image_url", { image_url: "blob:https://example.com/0f1e" }],
    ["slack_file", { slack_file: { id: "F123" } }],
    ["image_url in capitals", { image_url: " BLOB:https://example.com/0f1e" }],
  ])("shows an image from a blob: %s without Open in new window", (_, source) => {
    const block = { type: "image", ...source, alt_text: "a widget" };
    const { container } = render(
      <BlockKitProvider resolvers={{ slackFile: () => ({ url: "blob:https://example.com/0f1e" }) }}>
        <Image block={block as never} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(screen.getByRole("img", { name: "a widget" }).getAttribute("src")).toBe(
      "blob:https://example.com/0f1e",
    );
    expect(container.querySelector("a")).toBeNull();
    expect(screen.queryByLabelText("Open in new window")).toBeNull();
    expect(screen.getByRole("button", { name: "More actions" })).toBeTruthy();
  });

  // Slack lists Hide image there and leaves the image where it is (catalog/container/with-image@menu-hide).
  it("keeps the image in a container after Hide image, with the focus on More actions", () => {
    const block = {
      type: "container",
      child_blocks: [{ type: "image", image_url: "https://example.com/a.png", alt_text: "a cat" }],
    };
    render(<Container block={block as never} blockId="b1" index={0} />);
    const more = screen.getByRole("button", { name: "More actions" });
    fireEvent.click(more);
    fireEvent.click(screen.getByRole("menuitem", { name: "Hide image" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("img", { name: "a cat" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "More actions" }));
  });

  // extra/{fidelity/image,modal,home}/alt-tooltip and alt-tooltip-titled, catalog/container/with-image
  describe("with the pointer on it", () => {
    const image = { type: "image", image_url: "https://example.com/a.png", alt_text: "a cat" };
    const title = { type: "plain_text", text: "Whiskers" };
    const rest = (el: Element) => {
      fireEvent.mouseEnter(el);
      act(() => vi.advanceTimersByTime(300));
    };
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it.each([
      ["a message", () => <Blocks blocks={[image] as never} />],
      ["a message, with a title", () => <Blocks blocks={[{ ...image, title }] as never} />],
      [
        "a container",
        () => <Blocks blocks={[{ type: "container", child_blocks: [image] }] as never} />,
      ],
      [
        "a modal",
        () => <Modal view={{ type: "modal", title, blocks: [{ ...image, title }] } as never} />,
      ],
      ["the Home tab", () => <HomeTab view={{ type: "home", blocks: [image] } as never} />],
    ])("shows its alt text in a tooltip in %s", (_, draw) => {
      const { container } = render(draw());
      const img = container.querySelector("img.sbk-image__img")!;
      rest(img);
      expect(screen.getByRole("tooltip").textContent).toBe("a cat");
      fireEvent.mouseLeave(img);
      expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it.each(["", "  "])("shows no tooltip without alt text (%j)", (alt_text) => {
      const { container } = render(<Blocks blocks={[{ ...image, alt_text }] as never} />);
      rest(container.querySelector("img.sbk-image__img")!);
      expect(screen.queryByRole("tooltip")).toBeNull();
    });
  });

  // Slack draws it this way in extra/modal/common-blocks and extra/home/common-blocks.
  describe.each(["modal", "home"] as const)("in a %s view", (type) => {
    const show = (block: object) => {
      const image = { type: "image", image_url: "https://example.com/a.png", alt_text: "a cat" };
      const title = { type: "plain_text" as const, text: "Pets" };
      const blocks = [{ ...image, ...block }] as never;
      const { container } = render(
        <BlockKitProvider resolvers={{ imageSize: () => 71_861 }}>
          {type === "modal" ? (
            <Modal view={{ type, title, blocks }} />
          ) : (
            <HomeTab view={{ type, blocks }} />
          )}
        </BlockKitProvider>,
      );
      return container.querySelector(".sbk-image")!;
    };

    it("shows the title below the image, without the size or the caret", () => {
      const figure = show({ title: { type: "plain_text", text: "Mascot" } });
      const image = screen.getByRole("img", { name: "a cat" });
      const title = screen.getByText("Mascot");
      expect(image.compareDocumentPosition(title)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(figure.textContent).toBe("Mascot");
      expect(screen.queryByRole("button", { name: "Image preview" })).toBeNull();
    });

    it("leaves no room for a title that isn't there", () => {
      expect(show({}).children.length).toBe(1);
    });

    it("doesn't offer to hide the image, as nothing would bring it back", () => {
      show({});
      fireEvent.click(screen.getByRole("button", { name: "More actions" }));
      expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
        "Copy link",
      ]);
    });
  });

  // extra/home/container-media
  it("shows the title below an image in a container on the Home tab too", () => {
    const image = {
      type: "image",
      image_url: "https://example.com/a.png",
      alt_text: "a cat",
      title: { type: "plain_text", text: "Mascot" },
    };
    const blocks = [{ type: "container", child_blocks: [image] }] as never;
    const { container } = render(
      <BlockKitProvider>
        <HomeTab view={{ type: "home", blocks }} />
      </BlockKitProvider>,
    );
    expect(container.querySelector(".sbk-image")!.textContent).toBe("Mascot");
    expect(screen.queryByRole("button", { name: "Image preview" })).toBeNull();
  });

  describe("an image_url's size, through resolvers.imageSize", () => {
    // Block Kit Builder shows the size of the image it fetched: "(72 kB)" for a 71,861-byte
    // photo (catalog/image/title), whatever the payload's image_bytes says.
    it("shows Slack's (N kB) caption beside the caret", () => {
      const resolvers: Resolvers = {
        imageSize: (url) => (url === "https://example.com/tacos.jpg" ? 71_861 : undefined),
      };
      const block = { type: "image", image_url: "https://example.com/tacos.jpg", alt_text: "x" };
      const { container } = render(
        <BlockKitProvider resolvers={resolvers}>
          <Image block={block as never} blockId="b1" index={0} />
        </BlockKitProvider>,
      );
      expect(container.querySelector(".sbk-image__trigger")?.textContent?.trim()).toBe("(72 kB)");
    });

    // extra/fidelity/layout/aligned-blocks: "(598 B)" for a 598-byte image.
    it.each([
      [598, "(598 B)"],
      [999, "(999 B)"],
      [1000, "(1 kB)"],
    ])("shows a size of %i bytes as %s", (size, caption) => {
      const block = { type: "image", image_url: "https://example.com/dot.png", alt_text: "x" };
      const { container } = render(
        <BlockKitProvider resolvers={{ imageSize: () => size }}>
          <Image block={block as never} blockId="b1" index={0} />
        </BlockKitProvider>,
      );
      expect(container.querySelector(".sbk-image__trigger")?.textContent?.trim()).toBe(caption);
    });

    // Slack's caption reads " (72 kB)": the space separates it from a title and collapses at the
    // start of the row when there's none (catalog/image/title and no-title). The caret follows it
    // with no space in between.
    it("separates the caption from the title with a space, as Slack does", () => {
      const resolvers: Resolvers = { imageSize: () => 71_861 };
      const block = {
        type: "image",
        title: { type: "plain_text", text: "I love tacos" },
        image_url: "https://example.com/tacos.jpg",
        alt_text: "x",
      };
      const { container } = render(
        <BlockKitProvider resolvers={resolvers}>
          <Image block={block as never} blockId="b1" index={0} />
        </BlockKitProvider>,
      );
      expect(container.querySelector(".sbk-image__trigger")?.textContent).toBe(" (72 kB)");
    });

    it("leaves the caption out for an image the resolver doesn't know", () => {
      const resolvers: Resolvers = { imageSize: () => undefined };
      const block = { type: "image", image_url: "https://example.com/other.jpg", alt_text: "x" };
      const { container } = render(
        <BlockKitProvider resolvers={resolvers}>
          <Image block={block as never} blockId="b1" index={0} />
        </BlockKitProvider>,
      );
      // A space still keeps the caret off a title.
      expect(container.querySelector(".sbk-image__trigger")?.textContent).toBe(" ");
    });
  });

  describe("slack_file, through resolvers.slackFile", () => {
    const resolvers: Resolvers = {
      slackFile: (file) =>
        file.id === "F123" ? { url: "https://files.example/taco.jpg", size: 400_401 } : undefined,
    };
    const withResolvers = (ui: React.ReactElement) =>
      render(<BlockKitProvider resolvers={resolvers}>{ui}</BlockKitProvider>);

    // Slack counts decimal kilobytes: its Builder shows "(400 kB)" for a 400,401-byte file.
    it("shows a resolved file as the image, with Slack's (N kB) size beside the caret", () => {
      const block = { type: "image", slack_file: { id: "F123" }, alt_text: "a shared file" };
      const { container } = withResolvers(<Image block={block as never} blockId="b1" index={0} />);
      const img = container.querySelector("img") as HTMLImageElement;
      expect([img.getAttribute("src"), img.alt]).toEqual([
        "https://files.example/taco.jpg",
        "a shared file",
      ]);
      expect(container.querySelector(".sbk-image__trigger")?.textContent?.trim()).toBe("(400 kB)");
      expect(container.querySelector(".sbk-image__fallback")).toBeNull();
    });

    it.each([null, undefined])("draws it as a file when image_url is %s", (image_url) => {
      const block = { type: "image", image_url, slack_file: { id: "F123" }, alt_text: "file" };
      const { container } = withResolvers(<Image block={block as never} blockId="b1" index={0} />);
      expect(container.querySelector("img")?.getAttribute("src")).toBe(
        "https://files.example/taco.jpg",
      );
      expect(container.querySelector(".sbk-image__trigger")?.textContent?.trim()).toBe("(400 kB)");
    });

    it("leaves the size out when the resolver doesn't know it", () => {
      const resolve: Resolvers = { slackFile: () => ({ url: "https://files.example/taco.jpg" }) };
      const block = {
        type: "image",
        slack_file: { url: "https://files.slack.com/x" },
        alt_text: "x",
      };
      const { container } = render(
        <BlockKitProvider resolvers={resolve}>
          <Image block={block as never} blockId="b1" index={0} />
        </BlockKitProvider>,
      );
      expect(container.querySelector(".sbk-image__trigger")?.textContent?.trim()).toBe("");
      expect(container.querySelector("img")?.getAttribute("src")).toBe(
        "https://files.example/taco.jpg",
      );
    });

    it("keeps the placeholder when the resolver can't find the file", () => {
      const block = { type: "image", slack_file: { id: "F999" }, alt_text: "missing" };
      const { container } = withResolvers(<Image block={block as never} blockId="b1" index={0} />);
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector(".sbk-image__fallback")).toBeTruthy();
    });

    it("resolves an image element's slack_file too, as a section accessory", () => {
      const element = { type: "image", slack_file: { id: "F123" }, alt_text: "thumb" };
      const { container } = withResolvers(<ImageElement element={element as never} blockId="b1" />);
      expect(container.querySelector("img")?.getAttribute("src")).toBe(
        "https://files.example/taco.jpg",
      );
    });
  });
});

// Our own caret drawing, tuned against Slack's pixels (the browser tests in tools/visual, "image
// caret drawings", pin its edges and paint; the visual comparison checks it against Slack's
// screenshots).
describe("<Image> caret drawing", () => {
  const block = { type: "image", image_url: "https://example.com/a.png", alt_text: "tacos" };
  const caret = (hidden: boolean) => {
    const { container } = render(<Image block={block as never} blockId="b1" index={0} />);
    if (hidden) fireEvent.click(screen.getByRole("button", { name: "Image preview" }));
    return container.querySelector(".sbk-image__caret") as SVGSVGElement;
  };
  /** A path's corners, from absolute M, L, H and V commands. */
  const corners = (d: string) => {
    const points: number[][] = [];
    for (const [, cmd, args] of d.matchAll(/([MLHVZ])([^MLHVZ]*)/g)) {
      const n = args!
        .trim()
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number);
      const last = points.at(-1) ?? [0, 0];
      if (cmd === "M" || cmd === "L") points.push([n[0]!, n[1]!]);
      else if (cmd === "H") points.push([n[0]!, last[1]!]);
      else if (cmd === "V") points.push([last[0]!, n[0]!]);
    }
    return points;
  };
  const cornersOf = (svg: SVGSVGElement) => corners(svg.querySelector("path")!.getAttribute("d")!);

  it.each([
    ["shown", false],
    ["hidden", true],
  ])(
    "draws the caret for an image %s as one triangle, filled and stroked with round joins",
    (_n, hidden) => {
      const svg = caret(hidden);
      const shapes = [...svg.querySelectorAll("path, circle, rect, polygon")];
      const path = shapes[0]!;
      expect({
        viewBox: svg.getAttribute("viewBox"),
        hidden: svg.getAttribute("aria-hidden"),
        shapes: shapes.map((s) => s.tagName.toLowerCase()),
        corners: cornersOf(svg).length,
        closed: path.getAttribute("d")!.endsWith("Z"),
        fill: path.getAttribute("fill"),
        stroke: path.getAttribute("stroke"),
        width: path.getAttribute("stroke-width"),
        join: path.getAttribute("stroke-linejoin"),
      }).toEqual({
        viewBox: "0 0 20 20",
        hidden: "true",
        shapes: ["path"],
        corners: 3,
        closed: true,
        fill: "currentColor",
        stroke: "currentColor",
        width: "1.78",
        join: "round",
      });
    },
  );

  it("points the caret down while the image shows, its base level and centered on the box", () => {
    const [left, right, tip] = cornersOf(caret(false));
    expect(left![1]).toBe(right![1]);
    expect(tip![1]! - left![1]!).toBeGreaterThan(3);
    expect(tip![0]).toBe(10);
    expect(left![0]! + right![0]!).toBeCloseTo(20, 5);
  });

  // Slack draws an image's and a video's title caret from the same icon at the same size, so both
  // blocks draw it from the same triangle and paint.
  it("draws the shown image's caret as the video title's caret", () => {
    const paint = (svg: SVGSVGElement) => {
      const path = svg.querySelector("path")!;
      return ["d", "fill", "stroke", "stroke-width", "stroke-linejoin"].map((name) => [
        name,
        path.getAttribute(name),
      ]);
    };
    const image = paint(caret(false));
    cleanup();
    const { container } = render(
      <Video
        block={
          {
            type: "video",
            title: { type: "plain_text", text: "Clip" },
            video_url: "https://example.com/v",
            thumbnail_url: "https://example.com/t.png",
            alt_text: "Clip",
          } as never
        }
        blockId="b1"
        index={0}
      />,
    );
    const video = container.querySelector(".sbk-video__expand svg") as SVGSVGElement;
    expect(image).toEqual(paint(video));
    expect(image.every(([, value]) => value !== null)).toBe(true);
  });

  it("draws the hidden image's caret as the shown one turned a quarter, to point right", () => {
    const down = cornersOf(caret(false));
    cleanup();
    // A quarter turn about the box's center, from pointing down to pointing right.
    const turned = down.map(([x, y]) => [+y!.toFixed(3), +(20 - x!).toFixed(3)]);
    const right = cornersOf(caret(true));
    expect(right.map((p) => p.join(",")).sort()).toEqual(turned.map((p) => p.join(",")).sort());
  });
});
