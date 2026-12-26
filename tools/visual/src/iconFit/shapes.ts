/**
 * The constructions of our icons whose numbers `fit.ts` finds: what each is built from, which numbers
 * that leaves open, where the search for them may go, and the recordings that show the icon alone in its
 * box. `fits.json` keeps what was found.
 */
import fits from "./fits.json";

export interface Recording {
  /** The reference's name; its `@dark` one is used as well. */
  reference: string;
  /** Finds the icon's element. It's only used for its box and its color. */
  selector: string;
  /** Leaves out screens with fewer device pixels to a CSS pixel. */
  leastScale?: number;
  /** Leaves out screens with more. */
  mostScale?: number;
}

type Known = "its construction" | "its numbers" | "that its numbers were equal or close to Slack's";

export interface Shape {
  /**
   * What whoever wrote this knew of the icon we had, besides Slack's pixels. The search uses none of
   * it, but the choice of the construction can.
   */
  known: Known[];
  /** What else its record has to say, such as why more is off in a picture than may be. */
  note?: string;
  /** The side of the drawing's box, in its own units. */
  units: number;
  /** Each open number, with the lowest and highest value the search may start from and reach. */
  numbers: Record<string, [low: number, high: number]>;
  /** The drawing with these numbers, as the svg's content in `currentColor`. */
  draw(numbers: Record<string, number>): string;
  recordings: Recording[];
}

/** A number without the last digits a sum leaves; what's found is rounded to two decimals in `fit.ts`. */
const n = (value: number) => String(Number(value.toFixed(4)));

const chevron = ({ middle, half, ends, point, line }: Record<string, number>) =>
  `<path d="M${n(middle! - half!)} ${n(ends!)}L${n(middle!)} ${n(point!)}L${n(middle! + half!)} ${n(ends!)}" stroke="currentColor" stroke-width="${n(line!)}" stroke-linecap="round" stroke-linejoin="round"></path>`;

const qa = (name: string) => `svg[data-qa="${name}"]`;

/** Attributes of a line with round ends. */
const round = (line: number) =>
  `fill="none" stroke="currentColor" stroke-width="${n(line)}" stroke-linecap="round" stroke-linejoin="round"`;

/** Lines that all have round ends and corners. */
const outlined = (line: number, content: string) => `<g ${round(line)}>${content}</g>`;

/** A line to a point with two arms, up or down. */
const arrow = ({ middle, end, point, half, arms, line }: Record<string, number>) =>
  outlined(
    line!,
    `<path d="M${n(middle!)} ${n(end!)}V${n(point!)}M${n(middle! - half!)} ${n(arms!)}L${n(middle!)} ${n(point!)}L${n(middle! + half!)} ${n(arms!)}"></path>`,
  );

/**
 * An arrow to the upper right corner, `corner` to the right of and above the box's lower left one. Its
 * shaft starts a little inside, under the arms' line: where the three lines meet in one point, Chromium
 * paints a pixel of the angle between them too dark.
 */
const toCorner = ({ corner, arm, inset, shaft }: Record<string, number>) => {
  const [x, y] = [corner!, 20 - corner!];
  return `M${n(x - arm!)} ${n(y)}H${n(x)}V${n(y + arm!)}M${n(x - inset!)} ${n(y + inset!)}L${n(x - shaft!)} ${n(y + shaft!)}`;
};

/** That arrow, turned around the middle of the box. */
const turned = (numbers: Record<string, number>, turns: number[]) =>
  outlined(
    numbers.line!,
    turns
      .map((turn) => `<path d="${toCorner(numbers)}" transform="rotate(${turn} 10 10)"></path>`)
      .join(""),
  );

export const SHAPES: Record<string, Shape> = {
  /**
   * The arrow of a select, date or time field: a line through three points with round ends and a round
   * corner, the same on the left as on the right.
   */
  "chevron-down": {
    known: ["its construction", "its numbers", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      middle: [0, 20],
      /** From the middle to an end. */
      half: [0, 10],
      ends: [0, 20],
      point: [0, 20],
      line: [0.5, 4],
    },
    draw: chevron,
    recordings: [
      // 20px, as in every field with a search, a date or a time.
      {
        reference: "extra/fidelity/static-select/no-search-modal",
        selector: 'svg[data-qa="caret-down"]',
      },
      // 13px. At one device pixel to a CSS pixel its line is thinner than a pixel, which the browser
      // paints much lighter; that has a line of its own, below.
      {
        reference: "extra/fidelity/static-select/no-search",
        selector: 'svg[data-qa="caret-down"]',
        leastScale: 2,
      },
    ],
  },
  /**
   * The line of the same arrow at 13px on an ordinary screen, where its own is thinner than a pixel
   * (`Select.css`). The points stay where they are.
   */
  "chevron-down-13px": {
    known: ["its construction", "its numbers", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: { line: [0.5, 4] },
    draw: ({ line }) => chevron({ ...fits["chevron-down"].numbers, line: line! }),
    recordings: [
      {
        reference: "extra/fidelity/static-select/no-search",
        selector: 'svg[data-qa="caret-down"]',
        mostScale: 1,
      },
    ],
  },
  /** A line down to the point of two arms, above another line. */
  download: {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      middle: [5, 15],
      top: [0, 12],
      point: [8, 18],
      half: [1, 8],
      arms: [4, 16],
      base: [12, 20],
      baseHalf: [1, 8],
      line: [0.5, 3],
    },
    draw: ({ middle, top, point, half, arms, base, baseHalf, line }) =>
      `<path d="M${n(middle!)} ${n(top!)}V${n(point!)}M${n(middle! - half!)} ${n(arms!)}L${n(middle!)} ${n(point!)}L${n(middle! + half!)} ${n(arms!)}M${n(middle! - baseHalf!)} ${n(base!)}H${n(middle! + baseHalf!)}" ${round(line!)}></path>`,
    recordings: [
      { reference: "catalog/data-visualization/area-multi-series@menu", selector: qa("download") },
      { reference: "catalog/table/basic-data-table@menu+mobile", selector: qa("download") },
      { reference: "extra/fidelity/table/rows-30@table-hover", selector: qa("download") },
    ],
  },
  /** A filled square with round corners and a line through three points left out of it. */
  "checkbox-checked": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      edge: [0, 5],
      radius: [0, 6],
      startX: [3, 10],
      startY: [6, 14],
      cornerX: [6, 13],
      cornerY: [9, 17],
      endX: [9, 17],
      endY: [4, 12],
      line: [0.5, 3],
    },
    draw: ({ edge, radius, startX, startY, cornerX, cornerY, endX, endY, line }) => {
      const check = `M${n(startX!)} ${n(startY!)}L${n(cornerX!)} ${n(cornerY!)}L${n(endX!)} ${n(endY!)}`;
      const id = `${check}${n(line!)}`.replace(/[^\w]/g, "_");
      return (
        `<mask id="${id}"><rect width="20" height="20" fill="white"></rect>` +
        `<path d="${check}" ${round(line!).replace("currentColor", "black")}></path></mask>` +
        `<rect x="${n(edge!)}" y="${n(edge!)}" width="${n(20 - 2 * edge!)}" height="${n(20 - 2 * edge!)}" rx="${n(radius!)}" fill="currentColor" mask="url(#${id})"></rect>`
      );
    },
    recordings: [{ reference: "extra/fidelity/markdown/lists", selector: qa("checkbox-filled") }],
  },
  /**
   * A square with round corners, and two sides of another one behind it, below and to the left. The one
   * behind is the same on both sides of the diagonal through its corner, and turns in at its ends.
   */
  copy: {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      left: [3, 11],
      top: [0, 6],
      side: [6, 14],
      radius: [0, 4],
      backLeft: [0, 5],
      backTop: [3, 11],
      backBottom: [15, 20],
      backRadius: [0.2, 4],
      endRadius: [0.2, 4],
      line: [0.5, 3],
    },
    draw: (v) => {
      const [x, y, bottom, r, end] = [
        v.backLeft!,
        v.backTop!,
        v.backBottom!,
        v.backRadius!,
        v.endRadius!,
      ];
      const right = x + bottom - y;
      const [corner, turn] = [r, end].map((radius) => `A${n(radius)} ${n(radius)} 0 0 0`);
      return (
        `<g stroke="currentColor" stroke-width="${n(v.line!)}" stroke-linejoin="round">` +
        `<rect x="${n(v.left!)}" y="${n(v.top!)}" width="${n(v.side!)}" height="${n(v.side!)}" rx="${n(v.radius!)}"></rect>` +
        `<path d="M${n(x + end)} ${n(y)}${turn} ${n(x)} ${n(y + end)}V${n(bottom - r)}${corner} ${n(x + r)} ${n(bottom)}H${n(right - end)}${turn} ${n(right)} ${n(bottom - end)}"></path></g>`
      );
    },
    recordings: [
      { reference: "catalog/markdown/code", selector: qa("copy") },
      { reference: "extra/fidelity/table/rows-30@table-hover", selector: qa("copy") },
      { reference: "catalog/rich-text/kitchen-sink@hover-copy-1", selector: qa("copy") },
      { reference: "extra/fidelity/card/slack-icons", selector: qa("copy") },
    ],
  },
  /** Three circles joined by the lines that touch them, around a line and a dot. */
  warning: {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      middle: [7, 13],
      topY: [2, 8],
      half: [3, 9],
      baseY: [11, 18],
      radius: [0.3, 4],
      markTop: [4, 11],
      markEnd: [8, 14],
      dot: [11, 16],
      dotRadius: [0.3, 2],
      line: [0.5, 3],
    },
    draw: (v) => {
      const [m, top, half, base, r] = [v.middle!, v.topY!, v.half!, v.baseY!, v.radius!];
      // Outward from the right side, at a right angle to it.
      const long = Math.hypot(half, base - top);
      const [ox, oy] = [(r * (base - top)) / long, (-r * half) / long];
      const arc = `A${n(r)} ${n(r)} 0 0 1`;
      return (
        `<g stroke="currentColor" stroke-width="${n(v.line!)}" stroke-linecap="round">` +
        `<path d="M${n(m - ox)} ${n(top + oy)}${arc} ${n(m + ox)} ${n(top + oy)}L${n(m + half + ox)} ${n(base + oy)}${arc} ${n(m + half)} ${n(base + r)}H${n(m - half)}${arc} ${n(m - half - ox)} ${n(base + oy)}Z"></path>` +
        `<path d="M${n(m)} ${n(v.markTop!)}V${n(v.markEnd!)}"></path></g>` +
        `<circle cx="${n(m)}" cy="${n(v.dot!)}" r="${n(v.dotRadius!)}" fill="currentColor"></circle>`
      );
    },
    recordings: [{ reference: "extra/rich-text/more-styles", selector: qa("warning") }],
  },
  /**
   * A square with round corners, open at one of them, and an arrow leaving it there. All of it is the
   * same on both sides of the diagonal the arrow is on.
   */
  "new-window": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      left: [0, 7],
      top: [1, 8],
      open: [5, 13],
      radius: [0.2, 6],
      cornerX: [13, 20],
      cornerY: [0, 7],
      arm: [1, 8],
      shaft: [2, 14],
      line: [0.5, 3],
    },
    draw: (v) => {
      const [x, y, r, cx, cy] = [v.left!, v.top!, v.radius!, v.cornerX!, v.cornerY!];
      // The diagonal swaps right and up.
      const [right, bottom, openY] = [cx + cy - y, cx + cy - x, cx + cy - v.open!];
      const arc = `A${n(r)} ${n(r)} 0 0 0`;
      return (
        `<g stroke="currentColor" stroke-width="${n(v.line!)}" stroke-linejoin="round" stroke-linecap="round">` +
        `<path d="M${n(v.open!)} ${n(y)}H${n(x + r)}${arc} ${n(x)} ${n(y + r)}V${n(bottom - r)}${arc} ${n(x + r)} ${n(bottom)}H${n(right - r)}${arc} ${n(right)} ${n(bottom - r)}V${n(openY)}"></path>` +
        `<path d="M${n(cx - v.arm!)} ${n(cy)}H${n(cx)}V${n(cy + v.arm!)}M${n(cx)} ${n(cy)}L${n(cx - v.shaft!)} ${n(cy + v.shaft!)}"></path></g>`
      );
    },
    recordings: [
      {
        reference: "extra/fidelity/data-table/styled-links@hover-link-1",
        selector: qa("new-window"),
      },
    ],
  },
  /** A line up to the point of two arms. */
  "arrow-up": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      middle: [5, 15],
      end: [10, 20],
      point: [0, 10],
      half: [1, 8],
      arms: [3, 15],
      line: [0.5, 3],
    },
    draw: arrow,
    recordings: [
      { reference: "catalog/table/basic-data-table@sort-open", selector: qa("arrow-up") },
      { reference: "catalog/table/basic-data-table@sort-asc+mobile", selector: qa("arrow-up") },
    ],
  },
  /** The same, pointing down. */
  "arrow-down": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      middle: [5, 15],
      end: [0, 10],
      point: [10, 20],
      half: [1, 8],
      arms: [5, 17],
      line: [0.5, 3],
    },
    draw: arrow,
    recordings: [
      { reference: "catalog/table/basic-data-table@sort-open", selector: qa("arrow-down") },
      { reference: "catalog/table/basic-data-table@sort-desc", selector: qa("arrow-down") },
    ],
  },
  /** An arrow to the upper right corner, and the same one turned to the other corners. */
  expand: {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    note: "In dark, 4 pixels differ instead of 3: two new ones, 4 and 5 steps off, and one fewer of the old ones. No fit without it was found, and the comparison's own score is the same.",
    units: 20,
    numbers: { corner: [13, 20], arm: [1, 7], inset: [0, 2], shaft: [2, 9], line: [0.5, 3] },
    draw: (numbers) => turned(numbers, [0, 90, 180, 270]),
    recordings: [
      { reference: "catalog/table/basic-data-table", selector: qa("arrow-expand-full") },
    ],
  },
  /** An arrow to the upper right corner, and the same one turned to the opposite corner. */
  "expand-diagonal": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: { corner: [13, 20], arm: [1, 9], inset: [0, 2], shaft: [2, 9], line: [0.5, 3] },
    draw: (numbers) => turned(numbers, [0, 180]),
    recordings: [
      // 13px, where the line is thinner than a pixel of an ordinary screen.
      {
        reference: "extra/fidelity/table/rows-30@table-hover",
        selector: qa("expand-diagonal"),
        leastScale: 2,
      },
      {
        reference: "catalog/table/basic-data-table@hover-cell-1+mobile",
        selector: qa("expand-diagonal"),
      },
    ],
  },
};
