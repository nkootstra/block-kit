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
  /** Uses this many device pixels to a CSS pixel instead of those of our screens. */
  scale?: number;
  /** The number that says how far down our CSS moves the icon from Slack's box, in CSS pixels. */
  down?: string;
  /**
   * Counts smoothed edges in the comparison's own score too. It skips them by the pixels around them,
   * so an edge counts where a popup's shadow makes those uneven.
   */
  edges?: boolean;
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
  /** Numbers the search needs to match the pictures, but that our icon doesn't take over. */
  aside?: Record<string, [low: number, high: number]>;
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

/** Lines with round ends and corners, as the card's icons are drawn. */
const outline = (content: string, line: number) =>
  `<g stroke="currentColor" stroke-width="${n(line)}" stroke-linecap="round" stroke-linejoin="round">${content}</g>`;

/** The card's icons, which are all 24px. */
const inCard = (name: string): Recording[] => [
  {
    reference: ["extra/fidelity/card/slack-icons", "extra/fidelity/card/slack-icons-more"][
      MORE.includes(name) ? 1 : 0
    ]!,
    selector: qa(name),
  },
];
const MORE = [
  "eye-open",
  "refine",
  "caret-left",
  "caret-right",
  "screen",
  "help",
  "download",
  "new-window",
];

/** A line to the left or right through three points. */
const caret = ({ ends, point, half, line }: Record<string, number>) =>
  outline(
    `<path d="M${n(ends!)} ${n(10 - half!)}L${n(point!)} 10L${n(ends!)} ${n(10 + half!)}"></path>`,
    line!,
  );

const download = ({ middle, top, point, half, arms, base, baseHalf }: Record<string, number>) =>
  `M${n(middle!)} ${n(top!)}V${n(point!)}M${n(middle! - half!)} ${n(arms!)}L${n(middle!)} ${n(point!)}L${n(middle! + half!)} ${n(arms!)}M${n(middle! - baseHalf!)} ${n(base!)}H${n(middle! + baseHalf!)}`;

/** The calendar's numbers that aren't fitted. */
const CALENDAR = {
  half: 6.18,
  top: 1.43,
  bottom: 13.73,
  line: 1.11,
  bar: 3.81,
  barLine: 1.11,
  column: 3,
  firstRow: 6.89,
  secondRow: 9.2,
  thirdRow: 11.35,
  dot: 0.72,
};

const ICONS: Record<string, Shape> = {
  /**
   * A plug on the diagonal: two prongs on a straight edge, a body with a round back, and a cord that
   * ends in a bend. Drawn upright and turned.
   */
  plug: {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      /** The plug's middle line, from the middle of the icon. */
      middle: [-3, 3],
      half: [2, 8],
      edge: [-6, 1],
      /** Where the sides end and the round back starts, and how far that goes down. */
      side: [-4, 4],
      back: [1, 7],
      prong: [0.5, 5],
      prongTop: [-10, -3],
      cord: [4, 12],
      /** The cord's bend: how round it is, and how far it turns, in radians. */
      bend: [0.5, 5],
      turn: [0.5, 3],
      line: [0.5, 3],
    },
    draw: (v) => {
      const [m, r, turn] = [v.middle!, v.bend!, v.turn!];
      const prong = (side: 1 | -1) => `M${n(m + side * v.prong!)} ${n(v.prongTop!)}V${n(v.edge!)}`;
      const back = `A${n(v.half!)} ${n(v.back!)} 0 0 1 ${n(m - v.half!)} ${n(v.side!)}`;
      const end = `${n(m - r + r * Math.cos(turn))} ${n(v.cord! + r * Math.sin(turn))}`;
      return outline(
        `<path d="${prong(-1)}${prong(1)}M${n(m - v.half!)} ${n(v.edge!)}H${n(m + v.half!)}V${n(v.side!)}${back}ZM${n(m)} ${n(v.side! + v.back!)}V${n(v.cord!)}A${n(r)} ${n(r)} 0 0 1 ${end}" transform="translate(10 10) rotate(45)"></path>`,
        v.line!,
      );
    },
    recordings: [
      { reference: "extra/home/auth-provider", selector: qa("plug") },
      { reference: "extra/fidelity/auth-provider/mixed", selector: qa("plug") },
    ],
  },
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
  /**
   * Only the corners of the calendar's frame; the rest of it stays as it was. Slack's is a character of
   * its icon font, which the browser puts on a whole pixel, so its place and the rest of the frame are
   * searched for too, on a screen on which a corner has many pixels.
   */
  "calendar-corner": {
    known: ["its construction", "its numbers", "that its numbers were equal or close to Slack's"],
    units: 15,
    numbers: { radius: [0, 5] },
    aside: {
      half: [4, 7.4],
      top: [0, 4],
      bottom: [11, 15],
      line: [0.5, 2.5],
      bar: [2, 7],
      barLine: [0.4, 2.5],
      column: [1.5, 5],
      firstRow: [6, 8.2],
      secondRow: [8.2, 10.4],
      thirdRow: [10.4, 12.5],
      dot: [0.3, 1.5],
    },
    draw: (numbers) => {
      const v: typeof CALENDAR & { radius?: number } = { ...CALENDAR, ...numbers };
      const [left, width] = [7.5 - v.half, 2 * v.half];
      const rows = [v.firstRow, v.secondRow, v.thirdRow];
      return (
        `<rect x="${n(left)}" y="${n(v.top)}" width="${n(width)}" height="${n(v.bottom - v.top)}" rx="${n(v.radius!)}" stroke="currentColor" stroke-width="${n(v.line)}"></rect>` +
        `<rect x="${n(left)}" y="${n(v.bar)}" width="${n(width)}" height="${n(v.barLine)}" fill="currentColor"></rect>` +
        rows
          .flatMap((y, row) =>
            [-1, 0, 1]
              .slice(row ? 0 : 1)
              .map(
                (column) =>
                  `<circle cx="${n(7.5 + column * v.column)}" cy="${n(y)}" r="${n(v.dot)}" fill="currentColor"></circle>`,
              ),
          )
          .join("")
      );
    },
    recordings: [
      {
        reference: "extra/fidelity/datetimepicker/empty",
        selector: "i.c-icon--calendar",
        scale: 8,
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
    draw: (numbers) => `<path d="${download(numbers)}" ${round(numbers.line!)}></path>`,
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
      // Where the shaft starts, from the corner. Only the card's has it open.
      const inset = v.inset ?? 0;
      return outline(
        `<path d="M${n(v.open!)} ${n(y)}H${n(x + r)}${arc} ${n(x)} ${n(y + r)}V${n(bottom - r)}${arc} ${n(x + r)} ${n(bottom)}H${n(right - r)}${arc} ${n(right)} ${n(bottom - r)}V${n(openY)}"></path>` +
          `<path d="M${n(cx - v.arm!)} ${n(cy)}H${n(cx)}V${n(cy + v.arm!)}M${n(cx - inset)} ${n(cy + inset)}L${n(cx - v.shaft!)} ${n(cy + v.shaft!)}"></path>`,
        v.line!,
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
  /** A box with round corners, and a line through three points in it. */
  "card-email": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      half: [4, 10],
      top: [0, 7],
      bottom: [13, 20],
      radius: [0.2, 5],
      flapHalf: [2, 9],
      flap: [3, 11],
      point: [6, 16],
      line: [0.5, 3],
    },
    draw: ({ half, top, bottom, radius, flapHalf, flap, point, line }) =>
      outline(
        `<rect x="${n(10 - half!)}" y="${n(top!)}" width="${n(2 * half!)}" height="${n(bottom! - top!)}" rx="${n(radius!)}"></rect>` +
          `<path d="M${n(10 - flapHalf!)} ${n(flap!)}L10 ${n(point!)}L${n(10 + flapHalf!)} ${n(flap!)}"></path>`,
        line!,
      ),
    recordings: inCard("email"),
  },
  /** A circle around a dot and a line. */
  "card-info": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    note: "In the pictures of the comparison one more pixel differs than with the icon we had: it is 4 steps off instead of 2, at the edge of the dot. The icon as a whole is closer.",
    units: 20,
    numbers: {
      radius: [5, 10],
      dot: [3, 9],
      dotRadius: [0.3, 2.5],
      top: [6, 12],
      bottom: [10, 17],
      line: [0.5, 3],
    },
    draw: ({ radius, dot, dotRadius, top, bottom, line }) =>
      outline(
        `<circle cx="10" cy="10" r="${n(radius!)}"></circle>` +
          `<circle cx="10" cy="${n(dot!)}" r="${n(dotRadius!)}" fill="currentColor" stroke="none"></circle>` +
          `<path d="M10 ${n(top!)}V${n(bottom!)}"></path>`,
        line!,
      ),
    recordings: inCard("info"),
  },
  /** Three lines, one below the other. */
  "card-refine": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      first: [3, 9],
      firstHalf: [3, 10],
      second: [7, 13],
      secondHalf: [2, 8],
      third: [11, 17],
      thirdHalf: [0.5, 6],
      line: [0.5, 3],
    },
    draw: (v) =>
      outline(
        `<path d="${[
          [v.first!, v.firstHalf!],
          [v.second!, v.secondHalf!],
          [v.third!, v.thirdHalf!],
        ]
          .map(([y, half]) => `M${n(10 - half!)} ${n(y!)}H${n(10 + half!)}`)
          .join("")}"></path>`,
        v.line!,
      ),
    recordings: inCard("refine"),
  },
  /** A line through three points, the same above as below. */
  "card-caret-left": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: { ends: [8, 16], point: [4, 12], half: [1, 8], line: [0.5, 3] },
    draw: caret,
    recordings: inCard("caret-left"),
  },
  "card-caret-right": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: { ends: [4, 12], point: [8, 16], half: [1, 8], line: [0.5, 3] },
    draw: caret,
    recordings: inCard("caret-right"),
  },
  /** A box with round corners on a foot. */
  "card-screen": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      half: [4, 10],
      top: [0, 7],
      bottom: [9, 17],
      radius: [0.2, 5],
      foot: [14, 20],
      footHalf: [2, 9],
      line: [0.5, 3],
    },
    draw: ({ half, top, bottom, radius, foot, footHalf, line }) =>
      outline(
        `<rect x="${n(10 - half!)}" y="${n(top!)}" width="${n(2 * half!)}" height="${n(bottom! - top!)}" rx="${n(radius!)}"></rect>` +
          `<path d="M10 ${n(bottom!)}V${n(foot!)}M${n(10 - footHalf!)} ${n(foot!)}H${n(10 + footHalf!)}"></path>`,
        line!,
      ),
    recordings: inCard("screen"),
  },
  /** A bin with two lines on it, a lid with round upper corners, and a handle on that. */
  "card-trash": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      handleHalf: [0.5, 5],
      handle: [0, 4],
      handleRadius: [0.2, 3],
      lidHalf: [5, 10],
      lid: [2, 7],
      lidBottom: [5, 10],
      lidRadius: [0.2, 3],
      half: [4, 9],
      bottom: [15, 20],
      radius: [0.2, 5],
      bars: [0.5, 4],
      barTop: [7, 12],
      barBottom: [11, 17],
      line: [0.5, 3],
    },
    draw: (v) => {
      const across = (y: number, half: number, top: number, r: number) =>
        `M${n(10 - half)} ${n(y)}V${n(top + r)}A${n(r)} ${n(r)} 0 0 1 ${n(10 - half + r)} ${n(top)}H${n(10 + half - r)}A${n(r)} ${n(r)} 0 0 1 ${n(10 + half)} ${n(top + r)}V${n(y)}`;
      const [r, half, bottom] = [v.radius!, v.half!, v.bottom!];
      return outline(
        `<path d="${across(v.lid!, v.handleHalf!, v.handle!, v.handleRadius!)}${across(v.lidBottom!, v.lidHalf!, v.lid!, v.lidRadius!)}Z` +
          `M${n(10 - half)} ${n(v.lidBottom!)}V${n(bottom - r)}A${n(r)} ${n(r)} 0 0 0 ${n(10 - half + r)} ${n(bottom)}H${n(10 + half - r)}A${n(r)} ${n(r)} 0 0 0 ${n(10 + half)} ${n(bottom - r)}V${n(v.lidBottom!)}` +
          `M${n(10 - v.bars!)} ${n(v.barTop!)}V${n(v.barBottom!)}M${n(10 + v.bars!)} ${n(v.barTop!)}V${n(v.barBottom!)}"></path>`,
        v.line!,
      );
    },
    recordings: inCard("trash"),
  },
  /** A part of a circle that ends near the corner of an arrow, and the same one turned half around. */
  "card-refresh": {
    known: ["its construction", "its numbers", "that its numbers were equal or close to Slack's"],
    note: "The construction was changed after our old numbers had been seen: the part of a circle no longer ends in the arrow's corner.",
    units: 20,
    numbers: {
      startX: [0, 6],
      startY: [4, 10],
      radius: [5, 12],
      endX: [12, 20],
      endY: [3, 10],
      cornerX: [14, 20],
      cornerY: [4, 10],
      armX: [1, 9],
      armY: [1, 9],
      line: [0.5, 3],
    },
    draw: (v) => {
      const path = `M${n(v.startX!)} ${n(v.startY!)}A${n(v.radius!)} ${n(v.radius!)} 0 0 1 ${n(v.endX!)} ${n(v.endY!)}M${n(v.cornerX!)} ${n(v.cornerY! - v.armY!)}V${n(v.cornerY!)}H${n(v.cornerX! - v.armX!)}`;
      return outline(
        `<path d="${path}"></path><path d="${path}" transform="rotate(180 10 10)"></path>`,
        v.line!,
      );
    },
    recordings: inCard("refresh"),
  },
  /** A box with round corners and an antenna, with two dots and half an ellipse for its face. */
  "card-bot": {
    known: ["its construction", "its numbers", "that its numbers were equal or close to Slack's"],
    note: "The construction was changed after our old numbers had been seen: the mouth became half an ellipse.",
    units: 20,
    numbers: {
      half: [4, 10],
      top: [2, 9],
      bottom: [14, 20],
      radius: [0.2, 5],
      tip: [0, 4],
      tipRadius: [0.3, 3],
      eyes: [0.5, 5],
      eye: [7, 13],
      eyeRadius: [0.3, 2.5],
      mouthHalf: [1, 6],
      mouth: [9, 15],
      mouthDeep: [0.5, 5],
      line: [0.5, 3],
    },
    draw: (v) => {
      const dot = (x: number, y: number, r: number) =>
        `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="currentColor" stroke="none"></circle>`;
      return outline(
        `<rect x="${n(10 - v.half!)}" y="${n(v.top!)}" width="${n(2 * v.half!)}" height="${n(v.bottom! - v.top!)}" rx="${n(v.radius!)}"></rect>` +
          `<path d="M10 ${n(v.top!)}V${n(v.tip!)}"></path>` +
          dot(10, v.tip!, v.tipRadius!) +
          dot(10 - v.eyes!, v.eye!, v.eyeRadius!) +
          dot(10 + v.eyes!, v.eye!, v.eyeRadius!) +
          `<path d="M${n(10 - v.mouthHalf!)} ${n(v.mouth!)}H${n(10 + v.mouthHalf!)}A${n(v.mouthHalf!)} ${n(v.mouthDeep!)} 0 0 1 ${n(10 - v.mouthHalf!)} ${n(v.mouth!)}Z" fill="currentColor" stroke="none"></path>`,
        v.line!,
      );
    },
    recordings: inCard("bot"),
  },
  /** A circle around a question mark: a part of a circle, a bend that goes on from its end, a stem and a dot. */
  "card-help": {
    known: ["its construction", "its numbers", "that its numbers were equal or close to Slack's"],
    note: "The construction was changed after our old numbers had been seen: the question mark's bend goes on smoothly from the circle, and the circle may start and stand elsewhere.",
    units: 20,
    numbers: {
      radius: [5, 10],
      hookX: [8, 12],
      hook: [5, 10],
      hookRadius: [1, 4.5],
      /** How far below its left side the circle starts and how far past its right side it goes on, in radians. */
      start: [-0.5, 0.8],
      turn: [-0.5, 1.4],
      /** How far the bend goes straight on from the circle, and how straight it comes into the stem. */
      out: [0.1, 3],
      into: [0.1, 3],
      stem: [8, 13],
      stemEnd: [10, 15],
      dot: [12, 17],
      dotRadius: [0.3, 2.5],
      line: [0.5, 3],
    },
    draw: (v) => {
      const [x, y, r, turn] = [v.hookX!, v.hook!, v.hookRadius!, v.turn!];
      const [endX, endY] = [x + r * Math.cos(turn), y + r * Math.sin(turn)];
      const from = `${n(x - r * Math.cos(v.start!))} ${n(y + r * Math.sin(v.start!))}`;
      const bend = `${n(endX - v.out! * Math.sin(turn))} ${n(endY + v.out! * Math.cos(turn))} 10 ${n(v.stem! - v.into!)} 10 ${n(v.stem!)}`;
      return outline(
        `<circle cx="10" cy="10" r="${n(v.radius!)}"></circle>` +
          `<path d="M${from}A${n(r)} ${n(r)} 0 ${turn + v.start! > 0 ? 1 : 0} 1 ${n(endX)} ${n(endY)}C${bend}"></path>` +
          `<path d="M10 ${n(v.stem!)}V${n(v.stemEnd!)}" stroke-linecap="butt"></path>` +
          `<circle cx="10" cy="${n(v.dot!)}" r="${n(v.dotRadius!)}" fill="currentColor" stroke="none"></circle>`,
        v.line!,
      );
    },
    recordings: inCard("help"),
  },
  /** One arm of a star, from notch to notch around a round tip, turned to all five and made narrower. */
  "card-star": {
    known: ["its construction", "its numbers"],
    note: "The construction was changed after a first fit and after our old numbers had been seen: the arms are narrower than they are long (narrow). The three searches end at different sides for the arm, because Slack's star isn't quite regular and this is one arm turned five times.",
    units: 20,
    numbers: {
      middle: [8, 13],
      /** From the middle to a tip and to a notch. */
      tip: [6, 10],
      notch: [2, 6],
      /** Where a side goes from the notch, and how wide it comes to the tip. */
      sideX: [-1, 3],
      sideY: [0, 5],
      width: [0.1, 4],
      narrow: [0.8, 1.2],
      line: [0.5, 3],
    },
    draw: (v) => {
      const [x, y] = [v.notch! * Math.sin(Math.PI / 5), -v.notch! * Math.cos(Math.PI / 5)];
      const [inX, inY] = [x - v.sideX!, y - v.sideY!];
      const arm = [
        [-inX, inY],
        [-v.width!, -v.tip!],
        [0, -v.tip!],
        [v.width!, -v.tip!],
        [inX, inY],
        [x, y],
      ];
      const point = ([px, py]: number[], turn: number) =>
        `${n(10 + v.narrow! * (px! * Math.cos(turn) - py! * Math.sin(turn)))} ${n(v.middle! + px! * Math.sin(turn) + py! * Math.cos(turn))}`;
      const arms = [0, 1, 2, 3, 4].map(
        (k) => `C${arm.map((at) => point(at, (k * 2 * Math.PI) / 5)).join(" ")}`,
      );
      return outline(`<path d="M${point([-x, y], 0)}${arms.join("")}Z"></path>`, v.line!);
    },
    recordings: inCard("star"),
  },
  /**
   * A key on the diagonal: a ring around a smaller one, and a shaft that is open to it, with a round
   * end and one tooth.
   */
  "card-key": {
    known: ["its construction", "its numbers"],
    note: "The construction was changed after a first fit and after our old numbers had been seen: the hole has a middle of its own, and the sides of the shaft are apart from each other.",
    units: 20,
    numbers: {
      x: [5, 10],
      y: [10, 15],
      radius: [3, 7],
      hole: [0.5, 3],
      holeX: [-1, 1],
      holeY: [-1, 1],
      /** From the middle to the shaft's sides. */
      left: [0.5, 3.5],
      right: [0.5, 3.5],
      /** Up from the middle: where the round end starts, and the tooth's two sides. */
      end: [8, 16],
      toothTop: [6, 14],
      toothFoot: [5, 12],
      tooth: [2, 7],
      toothRadius: [0.1, 2],
      line: [0.5, 3],
    },
    draw: (v) => {
      const [r, left, right, t] = [v.radius!, v.left!, v.right!, v.toothRadius!];
      const open = (side: number) => n(-Math.sqrt(Math.max(0, r * r - side * side)));
      const end = n((left + right) / 2);
      const corner = `A${n(t)} ${n(t)} 0 0 1`;
      return outline(
        `<g transform="translate(${n(v.x!)} ${n(v.y!)}) rotate(45)">` +
          `<path d="M${n(right)} ${open(right)}A${n(r)} ${n(r)} 0 1 1 ${n(-left)} ${open(left)}V${n(-v.end!)}A${end} ${end} 0 0 1 ${n(right)} ${n(-v.end!)}V${n(-v.toothTop!)}H${n(v.tooth! - t)}${corner} ${n(v.tooth!)} ${n(t - v.toothTop!)}V${n(-v.toothFoot! - t)}${corner} ${n(v.tooth! - t)} ${n(-v.toothFoot!)}H${n(right)}Z"></path>` +
          `<circle cx="${n(v.holeX!)}" cy="${n(v.holeY!)}" r="${n(v.hole!)}"></circle></g>`,
        v.line!,
      );
    },
    recordings: inCard("key"),
  },
  /** An eye: a lens, the same on all four sides of its middle, around a circle. */
  "card-eye-open": {
    known: ["its construction", "its numbers"],
    units: 20,
    numbers: {
      middle: [8, 12],
      half: [5, 10],
      height: [3, 9],
      /** How far a corner goes straight up, and how flat the lid is in its middle. */
      corner: [0, 6],
      flat: [0.5, 9],
      radius: [1, 6],
      line: [0.5, 3],
    },
    draw: (v) => {
      const [y, w, h] = [v.middle!, v.half!, v.height!];
      const lid = (side: 1 | -1) =>
        `C${n(10 - side * w)} ${n(y - side * v.corner!)} ${n(10 - side * v.flat!)} ${n(y - side * h)} 10 ${n(y - side * h)}S${n(10 + side * w)} ${n(y - side * v.corner!)} ${n(10 + side * w)} ${n(y)}`;
      return outline(
        `<path d="M${n(10 - w)} ${n(y)}${lid(1)}${lid(-1)}Z"></path><circle cx="10" cy="${n(y)}" r="${n(v.radius!)}"></circle>`,
        v.line!,
      );
    },
    recordings: inCard("eye-open"),
  },
  /** A line through three points on a disk, in the color of what the disk is on. */
  connected: {
    known: ["its construction", "its numbers"],
    units: 20,
    numbers: {
      radius: [6, 10],
      startX: [4, 9],
      startY: [7, 13],
      cornerX: [6, 12],
      cornerY: [9, 16],
      endX: [10, 16],
      endY: [4, 10],
      line: [0.5, 3],
    },
    draw: (v) =>
      `<circle cx="10" cy="10" r="${n(v.radius!)}" fill="currentColor"></circle>` +
      `<path stroke="var(--background)" d="M${n(v.startX!)} ${n(v.startY!)}L${n(v.cornerX!)} ${n(v.cornerY!)}L${n(v.endX!)} ${n(v.endY!)}" fill="none" stroke-width="${n(v.line!)}" stroke-linecap="round" stroke-linejoin="round"></path>`,
    recordings: [
      { reference: "extra/fidelity/auth-provider/mixed", selector: qa("check-circle-filled") },
      { reference: "extra/home/auth-provider", selector: qa("check-circle-filled") },
    ],
  },
  /** A ring with two hands: a line through three points. */
  clock: {
    known: ["its construction", "its numbers"],
    note: "What may be off in the comparison's own score counts smoothed edges here. Six pictures in which a popup's shadow falls on the clock, in dark, have one more pixel that differs.",
    units: 20,
    numbers: {
      x: [9, 11],
      radius: [6, 9.5],
      ring: [0.5, 3],
      handX: [8, 11],
      handY: [9, 12],
      up: [3, 8],
      right: [11, 16],
      hand: [0.5, 3],
      down15: [-1, 1],
      down13: [-1, 1],
    },
    draw: (v) =>
      `<circle cx="${n(v.x!)}" cy="10" r="${n(v.radius!)}" stroke="currentColor" stroke-width="${n(v.ring!)}"></circle>` +
      `<path d="M${n(v.handX!)} ${n(v.up!)}V${n(v.handY!)}H${n(v.right!)}" ${round(v.hand!)}></path>`,
    recordings: [
      // Characters of Slack's icon font. The browser moves them to a whole pixel, each
      // size by another part of one, so our CSS moves the two sizes too.
      {
        reference: "extra/fidelity/datetimepicker/empty",
        selector: "i.c-icon--clock-o",
        down: "down15",
        edges: true,
      },
      {
        reference: "catalog/actions/timepicker",
        selector: "i.c-icon--clock-o",
        down: "down13",
        edges: true,
      },
    ],
  },
  /** The clock as the character of our own font that the fields show, by its place in the box too. */
  "clock-character": {
    known: ["its construction", "its numbers"],
    units: 20,
    numbers: {
      x: [9, 11],
      y: [9, 11],
      radius: [6, 9.5],
      ring: [0.5, 3],
      handX: [8, 11],
      handY: [9, 12],
      up: [3, 8],
      right: [11, 16],
      hand: [0.5, 3],
    },
    draw: (v) =>
      `<circle cx="${n(v.x!)}" cy="${n(v.y!)}" r="${n(v.radius!)}" stroke="currentColor" stroke-width="${n(v.ring!)}"></circle>` +
      `<path d="M${n(v.handX!)} ${n(v.up!)}V${n(v.handY!)}H${n(v.right!)}" ${round(v.hand!)}></path>`,
    recordings: [
      {
        reference: "extra/fidelity/datetimepicker/empty",
        selector: "i.c-icon--clock-o",
        scale: 8,
      },
    ],
  },
  /** An envelope as a character of our own font: a rounded frame with a flap, on the same middle. */
  "envelope-character": {
    known: ["its construction", "its numbers"],
    units: 32,
    numbers: {
      x: [8, 12],
      y: [8, 12],
      width: [12, 20],
      height: [8, 18],
      corner: [0.5, 5],
      frame: [0.5, 3],
      flapWidth: [6, 14],
      flapTop: [4, 10],
      flapFoot: [8, 14],
      flap: [0.5, 3],
    },
    draw: (v) => {
      const [x, y, width, height, flap] = [v.x!, v.y!, v.width!, v.height!, v.flapWidth! / 2];
      return inField(
        `<rect x="${n(x - width / 2)}" y="${n(y - height / 2)}" width="${n(width)}" height="${n(height)}" rx="${n(v.corner!)}" stroke="currentColor" stroke-width="${n(v.frame!)}"></rect>` +
          `<path d="M${n(x - flap)} ${n(v.flapTop!)}L${n(x)} ${n(v.flapFoot!)}L${n(x + flap)} ${n(v.flapTop!)}" ${round(v.flap!)}></path>`,
      );
    },
    note: "The font draws the flap's ends 0.06 lower than flapTop, 0.045px at 15px. On Linux, at one device pixel to a CSS pixel, their grays are then closer to Slack's. build/icon-fonts.py has it as FLAP_LOWER.",
    recordings: [
      {
        reference: "contexts/email_text_input/modal-input",
        selector: "i.c-icon--envelope-o",
        scale: 8,
      },
    ],
  },
  /**
   * A chain link as a character of our own font: two open links on a diagonal, the second the first
   * turned half around. A link is a long loop around a line beside that diagonal: a short side, a half
   * circle, the long side and a part of a circle. `far`, `near` and `start` are how far along the
   * diagonal the two circles are and the short side starts, from the middle of the icon.
   */
  "link-character": {
    known: ["its construction", "its numbers"],
    units: 32,
    numbers: {
      x: [8, 12],
      y: [8, 12],
      beside: [-3, 3],
      radius: [1.5, 5],
      far: [2, 9],
      near: [-3, 4],
      start: [0, 6],
      turn: [10, 120],
      stroke: [0.5, 3],
    },
    draw: (v) => {
      const at = (along: number, across: number) => {
        const [x, y] = [
          v.x! + (along + across) * Math.SQRT1_2,
          v.y! + (across - along) * Math.SQRT1_2,
        ];
        return `${n(x)} ${n(y)}`;
      };
      const [r, side, turn] = [v.radius!, v.beside!, (v.turn! * Math.PI) / 180];
      const arc = `A${n(r)} ${n(r)} 0 0 1 `;
      const link =
        `M${at(v.start!, side - r)}L${at(v.far!, side - r)}${arc}${at(v.far!, side + r)}` +
        `L${at(v.near!, side + r)}${arc}${at(v.near! - r * Math.sin(turn), side + r * Math.cos(turn))}`;
      return inField(
        `<g ${round(v.stroke!)}><path d="${link}"></path><path d="${link}" transform="rotate(180 ${n(v.x!)} ${n(v.y!)})"></path></g>`,
      );
    },
    recordings: [
      { reference: "contexts/url_text_input/modal-input", selector: "i.c-icon--link", scale: 8 },
    ],
  },
  /** A magnifying glass as a character of our own font: a ring, and a line from it on a diagonal. */
  "search-character": {
    known: ["its construction", "its numbers"],
    units: 20,
    numbers: {
      x: [7, 13],
      y: [7, 13],
      radius: [2, 6],
      ring: [0.5, 3],
      handle: [2, 10],
      line: [0.5, 3],
    },
    draw: (v) => {
      const at = (along: number) =>
        `${n(v.x! + along * Math.SQRT1_2)} ${n(v.y! + along * Math.SQRT1_2)}`;
      return (
        `<circle cx="${n(v.x!)}" cy="${n(v.y!)}" r="${n(v.radius!)}" stroke="currentColor" stroke-width="${n(v.ring!)}"></circle>` +
        `<path d="M${at(v.radius!)}L${at(v.radius! + v.handle!)}" ${round(v.line!)}></path>`
      );
    },
    recordings: [
      {
        reference: "catalog/table/basic-data-table@filter-match",
        selector: "i.c-icon--search-small",
        scale: 8,
      },
    ],
  },
  /** A star of four hollow sides, and two small filled ones. */
  "card-sparkle": {
    known: ["its construction", "that its numbers were equal or close to Slack's"],
    units: 20,
    numbers: {
      x: [10, 16],
      y: [7, 13],
      tall: [4, 10],
      wide: [2, 8],
      nearTip: [0, 3],
      downTip: [0.5, 8],
      nearSide: [0, 4],
      inSide: [0.5, 5],
      firstX: [1, 6],
      firstY: [3, 8],
      secondX: [3, 9],
      secondY: [13, 18],
      small: [0.8, 3],
      waist: [0, 1.2],
      smallLine: [0.2, 1.8],
      line: [0.5, 3],
    },
    draw: (v) => {
      const star = (x: number, y: number, points: [number, number][]) =>
        [
          [1, -1],
          [1, 1],
          [-1, 1],
          [-1, -1],
        ]
          .map(([sx, sy], i) => {
            const side = points.map(([a, b]) => `${n(x + sx! * a)} ${n(y + sy! * b)}`);
            const [from, ...rest] = i % 2 ? side.toReversed() : side;
            return `${i ? "" : `M${from}`}${rest.length === 3 ? "C" : "Q"}${rest.join(" ")}`;
          })
          .join("") + "Z";
      const large = star(v.x!, v.y!, [
        [0, v.tall!],
        [v.nearTip!, v.tall! - v.downTip!],
        [v.wide! - v.inSide!, v.nearSide!],
        [v.wide!, 0],
      ]);
      const small = (x: number, y: number) =>
        star(x, y, [
          [0, v.small!],
          [v.waist!, v.waist!],
          [v.small!, 0],
        ]);
      return outline(
        `<path d="${large}"></path>` +
          `<path d="${small(v.firstX!, v.firstY!)}${small(v.secondX!, v.secondY!)}" fill="currentColor" stroke-width="${n(v.smallLine!)}"></path>`,
        v.line!,
      );
    },
    recordings: inCard("sparkles"),
  },
};

/** Slack's icon in a text field has a 24px box around its 15px character, which has 20 units here. */
const inField = (icon: string) => `<g transform="translate(6 6)">${icon}</g>`;

export const SHAPES: Record<string, Shape> = {
  ...ICONS,
  // The card's 24px ones have numbers of their own. With those of the others, the edges of the download
  // icon are off on sharp screens, and more pixels of the new-window icon differ.
  "card-download": {
    ...ICONS.download!,
    draw: (numbers) => outline(`<path d="${download(numbers)}"></path>`, numbers.line!),
    recordings: inCard("download"),
  },
  "card-new-window": {
    ...ICONS["new-window"]!,
    // Where the shaft starts in the corner, one pixel is too dark for the comparison's own score.
    numbers: { ...ICONS["new-window"]!.numbers, inset: [0, 2] },
    recordings: inCard("new-window"),
  },
  // The card's trash can in a button and in a mention.
  trash: {
    ...ICONS["card-trash"]!,
    note: "The numbers found for the card's trash can had been seen before this was written.",
    recordings: [
      { reference: "extra/fidelity/icon-button/mixed", selector: qa("trash") },
      { reference: "catalog/agents/message-feedback", selector: qa("trash") },
      { reference: "extra/fidelity/rich-text-workflow-mention/default", selector: qa("trash") },
    ],
  },
};
