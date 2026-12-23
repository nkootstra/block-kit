import type { CSSProperties, ReactNode } from "react";

/**
 * Small inline icons shared by the table, plan and carousel blocks. Each is our own drawing, built
 * from strokes and dots and tuned by comparing its pixels with Slack's glyphs in the reference
 * snapshots (`catalog/table`, `catalog/agents`, `catalog/card-and-carousel`). None copies Slack's
 * paths.
 */

/** A magnifying glass, on a data table's Search button. */
export function SearchIcon() {
  return (
    <StrokeGlyph size={20}>
      <circle cx="9.05" cy="9.05" r="6.7" />
      <path d="M13.79 13.79L17.7 17.7" />
    </StrokeGlyph>
  );
}

/** The smaller, heavier magnifying glass inside a data table's filter box: Slack's `search-small`. */
export function SearchSmallIcon() {
  return (
    <StrokeGlyph size={20}>
      <circle cx="9.73" cy="10.71" r="3.48" />
      <path d="M12.23 13.24L14 15.03" />
    </StrokeGlyph>
  );
}

/** Two arrows pointing out to opposite corners: Slack's `expand-diagonal`, a data table cell's expand. */
export function ExpandDiagonalIcon() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" aria-hidden="true">
      <path
        d="M13.25 2.25h4.5v4.5M17.5 2.5l-5.75 5.75M6.75 17.75h-4.5v-4.5M2.5 17.5l5.75-5.75"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Four arrows pointing out to the corners, on a data table's expand button. */
export function ExpandIcon() {
  return (
    <StrokeGlyph size={20}>
      {[0, 90, 180, 270].map((turn) => (
        <path
          key={turn}
          d="M12.82 2.3H17.7V7.18M16.75 3.25L11.97 8.03"
          transform={`rotate(${turn} 10 10)`}
        />
      ))}
    </StrokeGlyph>
  );
}

/** Three dots in a column, on a data table's More actions button. */
export function KebabIcon() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor" aria-hidden="true">
      <circle cx="10" cy="3.9" r="1.84" />
      <circle cx="10" cy="10" r="1.84" />
      <circle cx="10" cy="16.1" r="1.84" />
    </svg>
  );
}

/** A caret pointing right, turned to point down when expanded (task card and plan toggles). */
const CARET_ROTATION = { right: undefined, down: "rotate(90deg)", left: "rotate(180deg)" };

export function CaretIcon({
  direction = "right",
  size = 13,
}: {
  direction?: "right" | "down" | "left";
  size?: number;
}) {
  const rotation = CARET_ROTATION[direction];
  return (
    <StrokeGlyph size={size} width={1.566} style={rotation ? { transform: rotation } : undefined}>
      {/* Butt-capped arms with their own end dots: the dot radius is tuned apart from the
          stroke, so the arm ends land on Slack's pixels whether the caret is turned or not. */}
      <path d="M8.295 6.407L12.253 10L8.295 13.593" strokeLinecap="butt" />
      <circle cx="8.295" cy="6.407" r="0.753" fill="currentColor" stroke="none" />
      <circle cx="8.295" cy="13.593" r="0.753" fill="currentColor" stroke="none" />
    </StrokeGlyph>
  );
}

const PAGE_CARETS = {
  left: { d: "M11.2 6.56L7.86 10L11.2 13.44", size: 20 },
  right: { d: "M8.55 6.56L11.95 10L8.55 13.44", size: 18 },
};

/** The carets on a data table's page buttons: Slack draws the previous page's larger than the next's. */
export function PageCaretIcon({ direction }: { direction: "left" | "right" }) {
  const { d, size } = PAGE_CARETS[direction];
  return (
    <StrokeGlyph size={size} width={1.45}>
      <path d={d} />
    </StrokeGlyph>
  );
}

/**
 * A chevron pointing down: on a sortable column header while it's hovered or focused, and at 15px on
 * a collapsible container.
 */
export function SortCaretIcon({ size }: { size?: number }) {
  return (
    <StrokeGlyph size={size} width={1.54}>
      <path d="M6.3 8.05L10 11.67L13.7 8.05" />
    </StrokeGlyph>
  );
}

/** An arrow pointing up, on the sort menu's Ascending item. */
export function ArrowUpIcon() {
  return (
    <StrokeGlyph>
      <path d="M10 16V4.4M5.2 9.2L10 4.4L14.8 9.2" />
    </StrokeGlyph>
  );
}

/** An arrow pointing down, on the sort menu's Descending item. */
export function ArrowDownIcon() {
  return (
    <StrokeGlyph>
      <path d="M10 4V15.6M5.2 10.8L10 15.6L14.8 10.8" />
    </StrokeGlyph>
  );
}

/** A check mark, beside the checked item of a menu. */
export function MenuCheckIcon() {
  return (
    <StrokeGlyph>
      <path d="M3.6 10.4L7.4 14.6L16.4 4.4" />
    </StrokeGlyph>
  );
}

/** A line drawing in a 20-unit box (16px unless sized), stroked 1.5 wide unless set, in the text color. */
function StrokeGlyph({
  children,
  size = 16,
  width = 1.5,
  style,
}: {
  children: ReactNode;
  size?: number;
  width?: number;
  style?: CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style}
    >
      {children}
    </svg>
  );
}
