import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectCappedTime } from "../test-utils";
import { DataVisualization } from "./DataVisualization";

/** DataVisualization's block prop is narrowed beyond `Json`; tests build plain JSON fixtures and cast in. */
function asDataVizBlock(value: object): ComponentProps<typeof DataVisualization>["block"] {
  return value as ComponentProps<typeof DataVisualization>["block"];
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("<DataVisualization>", () => {
  // Read from Block Kit Builder: a y-axis of "-9,000 | -6,000 | … | 6,000" ends its numbers 66px
  // in, the same as one of "0 | 100 | 200".
  it("keeps the y-axis numbers 66px in when they are six characters wide", () => {
    const block = {
      type: "data_visualization",
      title: "Net change",
      chart: {
        type: "bar",
        series: [
          {
            name: "Messages",
            data: [
              { label: "Mon", value: -8000 },
              { label: "Tue", value: 2000 },
              { label: "Wed", value: 5000 },
            ],
          },
        ],
        axis_config: { categories: ["Mon", "Tue", "Wed"], x_label: "Day", y_label: "Messages" },
      },
    };
    render(<DataVisualization block={asDataVizBlock(block)} blockId="b1" index={0} />);
    expect(screen.getByText("-9,000").getAttribute("transform")).toMatch(/^translate\(66 /);
  });

  it("renders a line chart with one path per series and a legend entry per series", () => {
    const block = {
      type: "data_visualization",
      title: "Messages sent",
      chart: {
        type: "line",
        series: [
          {
            name: "Desktop",
            data: [
              { label: "Mon", value: 100 },
              { label: "Tue", value: 200 },
            ],
          },
          {
            name: "Mobile",
            data: [
              { label: "Mon", value: 50 },
              { label: "Tue", value: 80 },
            ],
          },
        ],
        axis_config: { categories: ["Mon", "Tue"], x_label: "Day", y_label: "Messages" },
      },
    };
    const { container } = render(
      <DataVisualization block={asDataVizBlock(block)} blockId="b1" index={0} />,
    );
    expect(screen.getByText("Messages sent")).toBeTruthy();
    expect(container.querySelectorAll(".sbk-dataviz__body .sbk-chart__line").length).toBe(2);
    expect(screen.getByText("Desktop")).toBeTruthy();
    expect(screen.getByText("Mobile")).toBeTruthy();
    expect(screen.getByText("Day")).toBeTruthy();
    expect(screen.getByText("Messages")).toBeTruthy();
  });

  // extra/fidelity/data-visualization/area-order for areas; extra/fidelity/chart-table-modal/many-items
  // for lines, which keep the payload's order.
  it.each([
    ["area", ["Peak", "Same", "Steady"]],
    ["line", ["Steady", "Peak", "Same"]],
  ] as const)("paints the series of a chart of type %s in Slack's order", (type, order) => {
    const data = { Steady: [60, 60], Peak: [5, 90], Same: [90, 30] };
    const names = Object.keys(data);
    const block = {
      type: "data_visualization",
      title: "Order",
      chart: {
        type,
        series: Object.entries(data).map(([name, values]) => ({
          name,
          data: values.map((value, i) => ({ label: `W${i + 1}`, value })),
        })),
        axis_config: { categories: ["W1", "W2"] },
      },
    };
    const { container } = render(
      <DataVisualization block={asDataVizBlock(block)} blockId="b1" index={0} />,
    );
    // A series keeps the color of its place in the payload, in its area and in its line.
    const seriesOf = (color: string) => names[Number(/(\d+)\)/.exec(color)![1]) - 1];
    const paths = [...container.querySelectorAll<SVGPathElement>(".sbk-dataviz__body svg path")];
    const lines = paths.filter((path) => path.getAttribute("fill") === "none");
    expect(lines.map((path) => seriesOf(path.style.stroke))).toEqual([...order]);
    const areas = paths.filter((path) => path.getAttribute("fill") !== "none");
    expect(areas.map((path) => seriesOf(path.style.fill))).toEqual(
      type === "area" ? [...order] : [],
    );
  });

  // extra/fidelity/data-visualization/mixed: Slack's SVG holds every area, then every line. An area
  // painted after a line washes the line out where they overlap.
  it("paints every area of an area chart below all of its lines", () => {
    const series = (name: string, values: number[]) => ({
      name,
      data: values.map((value, i) => ({ label: `Day ${i + 1}`, value })),
    });
    const block = {
      type: "data_visualization",
      chart: { type: "area", series: [series("Desktop", [10, 40]), series("Mobile", [30, 20])] },
    };
    const { container } = render(
      <DataVisualization block={asDataVizBlock(block)} blockId="b1" index={0} />,
    );
    const painted = [...container.querySelectorAll(".sbk-dataviz__body svg path")].map((path) =>
      path.getAttribute("fill") === "none" ? "line" : "area",
    );
    expect(painted).toEqual(["area", "area", "line", "line"]);
  });

  it("ends a line chart's plot 3px plus half its last label short of the edge", () => {
    // Slack (ECharts) keeps the last category label 3px inside the chart: "Fri", 14.6444px wide in
    // 13px Lato, puts the last point at 406 - 3 - 7.3222 (extra/charts/area-twelve-series).
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext() {
          return {
            font: "",
            measureText: (text: string) => ({ width: text === "Fri" ? 14.6444 : 20 }),
          };
        }
      },
    );
    const block = {
      type: "data_visualization",
      chart: {
        type: "line",
        series: [
          {
            name: "Messages",
            data: ["Mon", "Tue", "Wed", "Thu", "Fri"].map((label) => ({ label, value: 1 })),
          },
        ],
        axis_config: { categories: ["Mon", "Tue", "Wed", "Thu", "Fri"] },
      },
    };
    render(<DataVisualization block={asDataVizBlock(block)} blockId="b1" index={0} />);
    expect(screen.getByText("Fri").getAttribute("transform")).toBe("translate(395.6778 342)");
  });

  it("renders a bar chart with a bar path per data point across all series", () => {
    const block = {
      type: "data_visualization",
      chart: {
        type: "bar",
        series: [
          {
            name: "Messages",
            data: [
              { label: "Mon", value: 10 },
              { label: "Tue", value: -5 },
            ],
          },
        ],
        axis_config: { categories: ["Mon", "Tue"] },
      },
    };
    const { container } = render(
      <DataVisualization block={asDataVizBlock(block)} blockId="b1" index={0} />,
    );
    const bars = [...container.querySelectorAll(".sbk-dataviz__body svg path")];
    expect(bars.length).toBe(2);
    // Slack rounds the top corners of a bar under the zero line as well, and leaves its bottom square
    // (catalog/data-visualization/bar-negative-values).
    for (const bar of bars)
      expect(bar.getAttribute("d")).toMatch(/^M[^L]*A4 4 [^L]*L[^L]*A4 4 [^A]*Z$/);
  });

  it("renders a pie chart with one arc per segment, sized by value", () => {
    const block = {
      type: "data_visualization",
      title: "Share",
      chart: {
        type: "pie",
        segments: [
          { label: "A", value: 75 },
          { label: "B", value: 25 },
        ],
      },
    };
    const { container } = render(
      <DataVisualization block={asDataVizBlock(block)} blockId="b1" index={0} />,
    );
    const paths = container.querySelectorAll(".sbk-dataviz__body svg path");
    expect(paths.length).toBe(2);
    expect(screen.getByText("A")).toBeTruthy();
    expect(screen.getByText("B")).toBeTruthy();
  });

  it("draws at most Slack's 20 points of a series, however many the payload holds", () => {
    const bars = (n: number) =>
      asDataVizBlock({
        type: "data_visualization",
        chart: {
          type: "bar",
          axis_config: { categories: Array.from({ length: n }, (_, i) => String(i)) },
          series: [
            {
              name: "s",
              data: Array.from({ length: n }, (_, i) => ({ label: String(i), value: i })),
            },
          ],
        },
      });
    const n = 40_000;
    // Built before the clock starts: only the drawing is timed, and it shouldn't grow with n.
    const blocks = new Map([n / 4, n].map((size) => [size, bars(size)]));
    const { container } = render(
      <DataVisualization block={blocks.get(n)!} blockId="b1" index={0} />,
    );
    expect(container.querySelectorAll(".sbk-dataviz__body svg path").length).toBe(20);
    cleanup();
    expectCappedTime((size) => {
      render(<DataVisualization block={blocks.get(size)!} blockId="b1" index={0} />).unmount();
    }, n);
  });

  it("draws at most Slack's 12 series and 12 pie segments", () => {
    const series = Array.from({ length: 30 }, (_, i) => ({
      name: `s${i}`,
      data: [{ label: "a", value: i + 1 }],
    }));
    const segments = Array.from({ length: 30 }, (_, i) => ({ label: `p${i}`, value: i + 1 }));
    const { container } = render(
      <>
        <DataVisualization
          block={asDataVizBlock({ type: "data_visualization", chart: { type: "line", series } })}
          blockId="b1"
          index={0}
        />
        <DataVisualization
          block={asDataVizBlock({ type: "data_visualization", chart: { type: "pie", segments } })}
          blockId="b2"
          index={1}
        />
      </>,
    );
    expect(container.querySelectorAll(".sbk-dataviz__legend-entry").length).toBe(24);
    expect(screen.queryByText("s12")).toBeNull();
    expect(screen.queryByText("p12")).toBeNull();
  });

  it("renders nothing when the block has no chart", () => {
    const block = { type: "data_visualization" };
    const { container } = render(
      <DataVisualization block={asDataVizBlock(block)} blockId="b1" index={0} />,
    );
    expect(container.firstChild).toBeNull();
  });

  // `extra/fidelity/data-visualization/many-items`: 20 categories don't fit side by side, so Slack
  // turns their labels 45°, by a matrix of three decimals; five do.
  it.each([
    [20, true, /^matrix\(0\.707 -0\.707 0\.707 0\.707 [\d.]+ [\d.]+\)$/],
    [5, false, /^translate\([\d.]+ [\d.]+\)$/],
  ])("with %i categories, turns the labels: %s", (count, turned, transform) => {
    const data = Array.from({ length: count }, (_, i) => ({ label: `D${i + 1}`, value: i }));
    const block = {
      type: "data_visualization",
      chart: { type: "bar", series: [{ name: "Requests", data }] },
    };
    const { container } = render(
      <DataVisualization block={asDataVizBlock(block)} blockId="b1" index={0} />,
    );
    const label = screen.getByText("D1", { selector: "text" });
    expect(label.getAttribute("transform")).toMatch(transform);
    expect(container.querySelector(".sbk-chart--rotated") !== null).toBe(turned);
  });
});
