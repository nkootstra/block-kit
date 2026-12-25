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

export interface Shape {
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

export const SHAPES: Record<string, Shape> = {
  /**
   * The arrow of a select, date or time field: a line through three points with round ends and a round
   * corner, the same on the left as on the right.
   */
  "chevron-down": {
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
};
