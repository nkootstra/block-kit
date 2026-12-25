import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Video } from "./Video";

afterEach(cleanup);

const block = {
  type: "video",
  title: { type: "plain_text", text: "How to use Slack." },
  title_url: "https://www.youtube.com/watch?v=RRxQQxiM7AA",
  description: { type: "plain_text", text: "Slack is a new way to communicate." },
  video_url: "https://www.youtube.com/embed/RRxQQxiM7AA",
  alt_text: "How to use Slack?",
  thumbnail_url: "https://cdn.block-kit.dev/samples/video-thumbnail.d894bef5.jpg",
  author_name: "Arcado Buendia",
  provider_name: "YouTube",
  provider_icon_url: "https://cdn.block-kit.dev/samples/play-icon.24cf386c.png",
};

describe("<Video>", () => {
  it("renders the provider, author, description and title", () => {
    render(<Video block={block as never} blockId="b1" index={0} />);
    expect(screen.getByText("YouTube")).toBeTruthy();
    expect(screen.getByText("Arcado Buendia")).toBeTruthy();
    expect(screen.getByText("Slack is a new way to communicate.")).toBeTruthy();
    expect(screen.getByText("How to use Slack.")).toBeTruthy();
  });

  it("links the title to title_url", () => {
    render(<Video block={block as never} blockId="b1" index={0} />);
    const link = screen.getByText("How to use Slack.").closest("a");
    expect(link?.getAttribute("href")).toBe(block.title_url);
  });

  it("renders the thumbnail inside the frame with a play button", () => {
    const { container } = render(<Video block={block as never} blockId="b1" index={0} />);
    const thumb = container.querySelector("img.sbk-video__thumb") as HTMLImageElement;
    expect(thumb.src).toBe(block.thumbnail_url);
    expect(container.querySelector(".sbk-video__play")).toBeTruthy();
  });

  it("opens video_url from the frame link, falling back to title_url", () => {
    const { container } = render(<Video block={block as never} blockId="b1" index={0} />);
    const frame = container.querySelector("a.sbk-video__frame") as HTMLAnchorElement;
    expect(frame.getAttribute("href")).toBe(block.video_url);

    const { video_url, ...withoutVideoUrl } = block;
    const { container: c2 } = render(
      <Video block={withoutVideoUrl as never} blockId="b1" index={0} />,
    );
    const frame2 = c2.querySelector("a.sbk-video__frame") as HTMLAnchorElement;
    expect(frame2.getAttribute("href")).toBe(block.title_url);
  });

  // extra/fidelity/video/bylines
  it("leaves the provider out when there is no author, as Slack does", () => {
    const { author_name, ...rest } = block;
    const { container } = render(<Video block={rest as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-video")!.textContent!.trim()).toMatch(
      /^Slack is a new way to communicate\./,
    );
    expect(container.querySelectorAll("img")).toHaveLength(1);
  });

  // extra/fidelity/video/bylines: alone, the author is as bold as a provider.
  it("draws an author without a provider in the provider's style", () => {
    const { provider_name, provider_icon_url, ...rest } = block;
    const { container } = render(<Video block={rest as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-video__byline")!.textContent).toBe("Arcado Buendia");
    expect(container.querySelector(".sbk-video__provider")?.textContent).toBe("Arcado Buendia");
  });

  it("omits the byline row entirely when there is no author or provider", () => {
    const { author_name, provider_name, provider_icon_url, ...rest } = block;
    const { container } = render(<Video block={rest as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-video__byline")).toBeNull();
  });
});

// Our own icon drawings, tuned against Slack's pixels (the browser tests in tools/visual,
// "video icon drawings", pin their edges and paint; the visual comparison checks them against
// Slack's screenshots).
describe("<Video> icons", () => {
  const svgOf = (selector: string) => {
    const { container } = render(<Video block={block as never} blockId="b1" index={0} />);
    return container.querySelector(`${selector} svg`) as SVGSVGElement;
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

  it.each([
    ["play", ".sbk-video__play", "20", "3.29"],
    ["expand caret", ".sbk-video__expand", "16", "1.78"],
  ])("draws the %s as one triangle, filled and stroked with round joins", (_n, at, size, width) => {
    const svg = svgOf(at);
    const shapes = [...svg.querySelectorAll("path, circle, rect, polygon")];
    const path = shapes[0]!;
    expect({
      size: [svg.getAttribute("width"), svg.getAttribute("height")],
      viewBox: svg.getAttribute("viewBox"),
      hidden: svg.getAttribute("aria-hidden"),
      shapes: shapes.map((s) => s.tagName.toLowerCase()),
      corners: corners(path.getAttribute("d")!).length,
      closed: path.getAttribute("d")!.endsWith("Z"),
      fill: path.getAttribute("fill"),
      stroke: path.getAttribute("stroke"),
      width: path.getAttribute("stroke-width"),
      join: path.getAttribute("stroke-linejoin"),
    }).toEqual({
      size: [size, size],
      viewBox: "0 0 20 20",
      hidden: "true",
      shapes: ["path"],
      corners: 3,
      closed: true,
      fill: "currentColor",
      stroke: "currentColor",
      width,
      join: "round",
    });
  });

  it("points the play triangle right, its base upright and centered on the box", () => {
    const [top, tip, bottom] = corners(
      svgOf(".sbk-video__play").querySelector("path")!.getAttribute("d")!,
    );
    expect(top![0]).toBe(bottom![0]);
    expect(tip![0]! - top![0]!).toBeGreaterThan(10);
    expect(tip![1]).toBe(10);
    expect(top![1]! + bottom![1]!).toBeCloseTo(20, 5);
  });

  it("points the expand caret down, its base level and centered on the box", () => {
    const [left, right, tip] = corners(
      svgOf(".sbk-video__expand").querySelector("path")!.getAttribute("d")!,
    );
    expect(left![1]).toBe(right![1]);
    expect(tip![1]! - left![1]!).toBeGreaterThan(3);
    expect(tip![0]).toBe(10);
    expect(left![0]! + right![0]!).toBeCloseTo(20, 5);
  });
});
