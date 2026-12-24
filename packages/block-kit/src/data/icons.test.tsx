import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CaretIcon,
  ExpandIcon,
  KebabIcon,
  MenuCheckIcon,
  PageCaretIcon,
  SearchIcon,
  SearchSmallIcon,
  SortCaretIcon,
} from "./icons";

afterEach(cleanup);

const svgOf = (icon: ReactElement) => render(icon).container.querySelector("svg")!;

/** A path's vertices, in order, from the absolute M, L, H and V commands our drawings use. */
const vertices = (d: string) => {
  const points: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (const [, command, args] of d.matchAll(/([MLHV])([^MLHV]*)/g)) {
    const n = args!
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (command === "H") x = n[0]!;
    else if (command === "V") y = n[0]!;
    else [x, y] = [n[0]!, n[1]!];
    points.push([x, y]);
  }
  return points;
};

describe("data table and caret icons", () => {
  // Each icon is told apart by its shapes, in order, how they're painted and how wide its
  // strokes are, so an icon drawn under the wrong name fails. The browser tests (tools/visual,
  // "data table and caret icon drawings") pin each drawing's extents, edges and paint; the visual
  // comparison in CI is what checks them against Slack's screenshots.
  it.each([
    ["search", () => <SearchIcon />, 20, "stroke 1.51", ["circle", "path"]],
    ["search small", () => <SearchSmallIcon />, 20, "stroke 1.5", ["circle", "path"]],
    ["expand", () => <ExpandIcon />, 20, "stroke 1.5", ["path", "path", "path", "path"]],
    ["kebab", () => <KebabIcon />, 20, "fill", ["circle", "circle", "circle"]],
    ["sort caret", () => <SortCaretIcon />, 16, "stroke 1.54", ["path"]],
    ["caret", () => <CaretIcon />, 13, "stroke 1.566", ["path", "circle", "circle"]],
    ["previous page", () => <PageCaretIcon direction="left" />, 20, "stroke 1.6", ["path"]],
    ["next page", () => <PageCaretIcon direction="right" />, 18, "stroke 1.45", ["path"]],
    ["arrow up", () => <ArrowUpIcon />, 16, "stroke 1.5", ["path"]],
    ["arrow down", () => <ArrowDownIcon />, 16, "stroke 1.5", ["path"]],
    ["check", () => <MenuCheckIcon />, 16, "stroke 1.5", ["path"]],
  ] as const)("draws the %s icon with its own glyph", (_name, icon, size, paint, shapes) => {
    const svg = svgOf(icon());
    const stroke = svg.getAttribute("stroke");
    expect({
      size: [svg.getAttribute("width"), svg.getAttribute("height")],
      viewBox: svg.getAttribute("viewBox"),
      hidden: svg.getAttribute("aria-hidden"),
      paint:
        stroke === "currentColor"
          ? `stroke ${svg.getAttribute("stroke-width")}`
          : svg.getAttribute("fill") === "currentColor"
            ? "fill"
            : null,
      shapes: [...svg.querySelectorAll("path, circle, rect, polygon")].map((s) =>
        s.tagName.toLowerCase(),
      ),
    }).toEqual({
      size: [String(size), String(size)],
      viewBox: "0 0 20 20",
      hidden: "true",
      paint,
      shapes,
    });
  });

  it("gives a stroked icon round caps and joins and leaves its inside unfilled", () => {
    for (const icon of [
      () => <SearchIcon />,
      () => <CaretIcon />,
      () => <ArrowUpIcon />,
      () => <MenuCheckIcon />,
    ]) {
      const svg = svgOf(icon());
      expect({
        fill: svg.getAttribute("fill"),
        cap: svg.getAttribute("stroke-linecap"),
        join: svg.getAttribute("stroke-linejoin"),
      }).toEqual({ fill: "none", cap: "round", join: "round" });
      cleanup();
    }
  });

  it("ends the caret's arms with filled dots instead of round caps", () => {
    const svg = svgOf(<CaretIcon />);
    const arms = svg.querySelector("path")!;
    const ends = (arms.getAttribute("d")!.match(/[\d.]+ [\d.]+/g) ?? []).map((p) => p.split(" "));
    expect({
      cap: arms.getAttribute("stroke-linecap"),
      dots: [...svg.querySelectorAll("circle")].map((c) => ({
        at: [c.getAttribute("cx"), c.getAttribute("cy")],
        r: c.getAttribute("r"),
        fill: c.getAttribute("fill"),
        stroke: c.getAttribute("stroke"),
      })),
    }).toEqual({
      cap: "butt",
      dots: [ends[0], ends[2]].map((at) => ({
        at,
        r: "0.753",
        fill: "currentColor",
        stroke: "none",
      })),
    });
    expect(ends.length).toBe(3);
  });

  // Which way each arrow and caret points, from its own vertices: the tip is the vertex the
  // strokes meet at, and it lies past the ends in the direction the glyph points.
  const tipAndEnds = (icon: ReactElement) => {
    const d = svgOf(icon).querySelector("path")!.getAttribute("d")!;
    const heads = d
      .split("M")
      .filter(Boolean)
      .map((part) => vertices(`M${part}`));
    const chevron = heads.find((h) => h.length === 3)!;
    return { tip: chevron[1]!, ends: [chevron[0]!, chevron[2]!] };
  };
  it.each([
    ["sort caret", () => <SortCaretIcon />, "down"],
    ["caret", () => <CaretIcon />, "right"],
    ["page caret right", () => <PageCaretIcon direction="right" />, "right"],
    ["page caret left", () => <PageCaretIcon direction="left" />, "left"],
    ["arrow up", () => <ArrowUpIcon />, "up"],
    ["arrow down", () => <ArrowDownIcon />, "down"],
  ] as const)("points the %s %s", (_name, icon, way) => {
    const { tip, ends } = tipAndEnds(icon());
    const ways: Record<string, [0 | 1, number]> = {
      up: [1, -1],
      down: [1, 1],
      left: [0, -1],
      right: [0, 1],
    };
    const [axis, sign] = ways[way]!;
    for (const end of ends) expect(sign * (tip[axis]! - end[axis]!)).toBeGreaterThan(3);
    // The two ends mirror each other across the line through the tip.
    expect(ends[0]![axis]).toBeCloseTo(ends[1]![axis]!, 5);
  });

  it("gives an arrow a shaft from its tip back past the head", () => {
    for (const [icon, way] of [
      [() => <ArrowUpIcon />, -1],
      [() => <ArrowDownIcon />, 1],
    ] as const) {
      const d = svgOf(icon()).querySelector("path")!.getAttribute("d")!;
      const [shaft] = d
        .split("M")
        .filter(Boolean)
        .map((part) => vertices(`M${part}`));
      const { tip } = tipAndEnds(icon());
      // A vertical shaft on the tip's line, running from beyond the head's ends to the tip.
      expect(shaft![0]![0]).toBe(tip[0]);
      expect(shaft![1]![0]).toBe(tip[0]);
      expect(way * (shaft![1]![1] - shaft![0]![1])).toBeGreaterThan(8);
      // The shaft ends at the tip, where the head's strokes meet, so no gap opens between them.
      expect(shaft![1]).toEqual(tip);
      cleanup();
    }
  });

  it("draws a check whose long arm rises to the right of its short one", () => {
    const [start, corner, end] = vertices(
      svgOf(<MenuCheckIcon />)
        .querySelector("path")!
        .getAttribute("d")!,
    );
    expect(corner![1]).toBeGreaterThan(start![1]);
    expect(corner![1]).toBeGreaterThan(end![1]);
    expect(end![0] - corner![0]).toBeGreaterThan(corner![0] - start![0]);
  });

  it("turns the caret with CSS for each direction", () => {
    const turn = (direction: "right" | "down" | "left") =>
      (svgOf(<CaretIcon direction={direction} />) as SVGSVGElement).style.transform;
    expect([turn("right"), turn("down"), turn("left")]).toEqual([
      "",
      "rotate(90deg)",
      "rotate(180deg)",
    ]);
  });

  it("sizes the caret as asked", () => {
    expect(svgOf(<CaretIcon size={20} />).getAttribute("width")).toBe("20");
  });

  it("turns the expand icon's arrow to each corner", () => {
    const turns = [...svgOf(<ExpandIcon />).querySelectorAll("path")].map((p) =>
      p.getAttribute("transform"),
    );
    expect(turns).toEqual([
      "rotate(0 10 10)",
      "rotate(90 10 10)",
      "rotate(180 10 10)",
      "rotate(270 10 10)",
    ]);
    const shapes = new Set(
      [...svgOf(<ExpandIcon />).querySelectorAll("path")].map((p) => p.getAttribute("d")),
    );
    expect(shapes.size).toBe(1);
  });
});
