import { useState } from "react";
import { CartesianChart, type ChartSeries } from "../charts/CartesianChart";
import { PieChart } from "../charts/PieChart";
import { colorForIndex } from "../charts/palette";
import { FullTable } from "../data/FullTable";
import { ChartActions } from "../data/HoverActions";
import { NumberText } from "../data/NumberText";
import { asArray, asObject, asString, objectsIn } from "../payloadValues";
import type { BlockProps, Json } from "../types";
import { inlineStyle } from "../inlineStyle";

interface AxisConfig {
  categories?: string[];
  x_label?: string;
  y_label?: string;
}

interface Chart extends Json {
  type: "line" | "area" | "bar" | "pie";
  series?: ChartSeries[];
  segments?: { label: string; value: number }[];
  axis_config?: AxisConfig;
}

interface DataVisualizationBlock extends Json {
  type: "data_visualization";
  title?: string;
  chart: Chart;
}

/*
 * Slack's limits for a chart: 12 series of at most 20 data points, one for each category (so at
 * most 20 categories), or 12 pie segments. Slack refuses a chart over them; here the rest is left
 * out, so a payload can't make the chart draw, or tabulate, without end.
 */
const MAX_SERIES = 12;
const MAX_POINTS = 20;
const MAX_CATEGORIES = 20;
const MAX_SEGMENTS = 12;

/**
 * The chart's data as Slack tabulates it for "View as table" and "Download chart data": a pie's
 * segments under "Label" and "Value", otherwise one row per series under "Series" and the
 * categories. Values are written as given ("1500", not "1,500"). Built only when it's asked for.
 */
function chartTable(chart: Chart, categories: string[]): string[][] {
  if (chart.type === "pie") {
    return [["Label", "Value"], ...(chart.segments ?? []).map((s) => [s.label, String(s.value)])];
  }
  return [
    ["Series", ...categories],
    ...(chart.series ?? []).map((s) => {
      // A series' value for a category is its first point with that label, else the point at the
      // category's position.
      const byLabel = new Map<string, ChartSeries["data"][number]>();
      for (const d of s.data) if (!byLabel.has(d.label)) byLabel.set(d.label, d);
      return [
        s.name,
        ...categories.map((label, i) =>
          String(byLabel.get(label)?.value ?? s.data[i]?.value ?? ""),
        ),
      ];
    }),
  ];
}

/** A name or label as text: a number as written, anything else that isn't a string as nothing. */
function label(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

/** The chart with every list, name and label the shape the charts read, whatever the payload held. */
function cleanChart(chart: Chart): Chart {
  const axis = asObject<AxisConfig>(chart.axis_config);
  return {
    ...chart,
    series: objectsIn<ChartSeries>(chart.series)
      .slice(0, MAX_SERIES)
      .map((s) => ({
        ...s,
        name: label(s.name),
        data: objectsIn<ChartSeries["data"][number]>(s.data)
          .slice(0, MAX_POINTS)
          .map((d) => ({ ...d, label: label(d.label) })),
      })),
    segments: objectsIn<{ label: string; value: number }>(chart.segments)
      .slice(0, MAX_SEGMENTS)
      .map((s) => ({ ...s, label: label(s.label) })),
    axis_config: axis && {
      categories:
        axis.categories === undefined
          ? undefined
          : asArray(axis.categories).slice(0, MAX_CATEGORIES).map(label),
      x_label: asString(axis.x_label),
      y_label: asString(axis.y_label),
    },
  };
}

function legendEntries(chart: Chart): { name: string; color: string }[] {
  if (chart.type === "pie") {
    return (chart.segments ?? []).map((s, i) => ({ name: s.label, color: colorForIndex(i) }));
  }
  return (chart.series ?? []).map((s, i) => ({ name: s.name, color: colorForIndex(i) }));
}

export function DataVisualization({ block }: BlockProps<DataVisualizationBlock>) {
  const [tableOpen, setTableOpen] = useState(false);
  const rawChart = asObject<Chart>(block.chart);
  if (!rawChart) return null;
  const chart = cleanChart(rawChart);
  const title = asString(block.title);
  const isPie = chart.type === "pie";
  const categories =
    chart.axis_config?.categories ?? chart.series?.[0]?.data.map((d) => d.label) ?? [];
  const legend = legendEntries(chart);
  const rows = () => chartTable(chart, categories);

  // The actions hang off the card, inside the scroller, as Slack's chartActionsGroup does: in a
  // narrow message the card stays 400px and scrolls inside a block-wide scroller, taking its menu
  // button along out of view until the card scrolls
  // (catalog/data-visualization/area-multi-series@hover-menu-1+mobile).
  return (
    <>
      <div className="sbk-dataviz-scroll">
        <div className="sbk-dataviz-frame sbk-hover-actions-host">
          <div className="sbk-dataviz">
            {title ? <h3 className="sbk-dataviz__title">{title}</h3> : null}
            <div
              className={isPie ? "sbk-dataviz__body sbk-dataviz__body--pie" : "sbk-dataviz__body"}
            >
              {!isPie && chart.axis_config?.y_label ? (
                <div className="sbk-dataviz__y-label">
                  <span className="sbk-dataviz__y-label-text">{chart.axis_config.y_label}</span>
                </div>
              ) : null}
              {chart.type === "pie" ? (
                <PieChart segments={chart.segments ?? []} />
              ) : (
                <CartesianChart
                  type={chart.type}
                  series={chart.series ?? []}
                  categories={categories}
                />
              )}
            </div>
            {!isPie && chart.axis_config?.x_label ? (
              <div className="sbk-dataviz__x-label">{chart.axis_config.x_label}</div>
            ) : null}
            {legend.length > 0 ? (
              <div
                className={
                  isPie ? "sbk-dataviz__legend sbk-dataviz__legend--pie" : "sbk-dataviz__legend"
                }
              >
                {legend.map((entry) => (
                  <span key={entry.name} className="sbk-dataviz__legend-entry">
                    <span
                      className="sbk-dataviz__legend-dot"
                      {...inlineStyle({ backgroundColor: entry.color })}
                    />
                    {entry.name}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          <ChartActions rows={rows} title={title} onViewTable={() => setTableOpen(true)} />
        </div>
      </div>
      {tableOpen ? (
        <FullTable
          title={title ?? ""}
          rows={rows().map((row) => row.map((cell, i) => <NumberText key={i} text={cell} />))}
          onClose={() => setTableOpen(false)}
        />
      ) : null}
    </>
  );
}
