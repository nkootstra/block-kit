import { type PointerEvent, useState } from "react";
import { ChartTooltip } from "./ChartTooltip";
import { colorForIndex, liftedColorForIndex } from "./palette";
import { useLastValue } from "./useLastValue";
import { inlineStyle } from "../inlineStyle";

export interface PieSegment {
  label: string;
  value: number;
}

/**
 * Builder's pie plot area is as wide as the card's content (406px in a desktop message, 374px in a
 * phone's 400px card) and 360px tall, with a pie of radius 144 centred in it. The pie is drawn
 * around x 0 of an `svg` that starts in the middle, so it needs no measured width and is in place in
 * a server's HTML too.
 */
const HEIGHT = 360;
const CENTER_Y = 180;
const RADIUS = 144;
/** How much a hovered slice grows, measured in Block Kit Builder (ECharts' `scaleSize`). */
const HOVER_GROWTH = 5;

/** Point on the pie's circle for a given angle in degrees, measured clockwise from 12 o'clock. */
function pointAt(angleDeg: number, radius = RADIUS) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: radius * Math.cos(rad), y: CENTER_Y + radius * Math.sin(rad) };
}

function segmentPath(startAngle: number, endAngle: number, radius = RADIUS): string {
  const sweep = endAngle - startAngle;
  const start = pointAt(startAngle, radius);
  const end = pointAt(endAngle, radius);
  const largeArc = sweep > 180 ? 1 : 0;
  if (sweep >= 359.999) {
    // A full circle, drawn as Slack's chart library does: one arc stopping 1e-4 rad short of its
    // start, with no edge to the centre (which would show as a white seam under the stroke).
    const stop = pointAt(startAngle + 360 - (1e-4 * 180) / Math.PI, radius);
    const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
    return `M${r4(start.x)} ${r4(start.y)}A${radius} ${radius} 0 1 1 ${r4(stop.x)} ${r4(stop.y)}Z`;
  }
  return `M0 ${CENTER_Y}L${start.x} ${start.y}A${radius} ${radius} 0 ${largeArc} 1 ${end.x} ${end.y}Z`;
}

/** The line around a slice. It takes the pointer too, 1px over the neighbor. */
const EDGE = { strokeWidth: 2, strokeLinejoin: "round" } as const;

/** Slack separates slices in the page color: white, or #1a1d21 in dark. */
const slicePaint = (color: string) => ({
  className: "sbk-chart__slice",
  ...inlineStyle({ fill: color, stroke: "var(--sbk-bg)" }),
  ...EDGE,
});

/**
 * The hovered slice's own element, which only takes the pointer. It keeps its edge, unseen: without
 * it, a pointer on the line between two slices would be on the other one with every move. The edge
 * is half a pixel wider than at rest, since a pointer right on its border can fall on either side.
 */
const SLICE_TARGET = {
  className: "sbk-chart__slice-target",
  fill: "none",
  stroke: "transparent",
  ...EDGE,
  strokeWidth: 3,
};

interface Hover {
  index: number;
  pointer: { x: number; y: number };
  box: { left: number; top: number; width: number; height: number };
}

export function PieChart({ segments }: { segments: PieSegment[] }) {
  const [hover, setHover] = useState<Hover | null>(null);
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  let angle = 0;
  const arcs = segments.map((segment, i) => {
    const value = Math.max(0, segment.value);
    const sweep = total > 0 ? (value / total) * 360 : 0;
    const start = angle;
    const end = angle + sweep;
    angle = end;
    const hovered = hover?.index === i;
    return {
      key: i,
      hovered,
      // Slack lifts the slice under the pointer and grows it 5px.
      d: segmentPath(start, end, hovered ? RADIUS + HOVER_GROWTH : RADIUS),
      color: hovered ? liftedColorForIndex(i) : colorForIndex(i),
    };
  });
  const lifted = arcs.find((a) => a.hovered);

  // Touch screens don't hover, so only a mouse or pen shows it.
  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerType === "touch") return;
    const index = (e.target as Element).getAttribute("data-index");
    if (index === null) {
      setHover(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setHover({
      index: Number(index),
      pointer: { x: e.clientX, y: e.clientY },
      box: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    });
  }

  // The tooltip keeps the last slice it showed while it fades out.
  const shown = useLastValue(hover);
  const segment = shown ? segments[shown.index] : undefined;
  return (
    <div className="sbk-chart">
      <svg
        className="sbk-chart__svg sbk-chart__svg--pie"
        width="100%"
        height={HEIGHT}
        role="img"
        aria-label="Pie chart"
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHover(null)}
      >
        {/* Only a place to draw from: without aria-hidden it reads as a second, nameless image. */}
        <svg x="50%" overflow="visible" aria-hidden="true">
          {arcs.map((arc) => (
            <path
              key={arc.key}
              data-index={arc.key}
              d={arc.d}
              {...(arc.hovered ? SLICE_TARGET : slicePaint(arc.color))}
            />
          ))}
          {/* The hovered slice is painted last, over its neighbours' separators, while its own
              element stays where it is and keeps the pointer. WebKit loses track of an element that
              moves in the page under the pointer, and then never tells that the pointer left. */}
          {lifted ? (
            <path data-hovered pointerEvents="none" d={lifted.d} {...slicePaint(lifted.color)} />
          ) : null}
        </svg>
      </svg>
      {shown && segment ? (
        <ChartTooltip
          open={hover !== null}
          pointer={shown.pointer}
          box={shown.box}
          rows={[{ name: segment.label, value: segment.value, color: colorForIndex(shown.index) }]}
        />
      ) : null}
    </div>
  );
}
