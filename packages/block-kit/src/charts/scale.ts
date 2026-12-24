/**
 * The y-axis scale of Slack's charts, worked out from Block Kit Builder: about five steps, each the
 * nearest of {1, 2, 3, 5, 10} * 10^n to a fifth of the range, always including 0. The range runs
 * from the step at or below the lowest value to the one at or above the highest, so there can be
 * more than five.
 */
export interface NiceScale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

/** Where Slack moves on to the next step: below 1.5 it's 1, below 2.5 it's 2, and so on. */
const STEPS = [
  { below: 1.5, step: 1 },
  { below: 2.5, step: 2 },
  { below: 4, step: 3 },
  { below: 7, step: 5 },
];

function niceStep(rawStep: number): number {
  if (rawStep <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  return (STEPS.find(({ below }) => rawStep / mag < below)?.step ?? 10) * mag;
}

export function niceLinearScale(dataMin: number, dataMax: number, targetIntervals = 5): NiceScale {
  const min = Math.min(0, dataMin);
  const max = Math.max(0, dataMax === dataMin ? dataMin + 1 : dataMax);
  const step = niceStep((max - min) / targetIntervals);
  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = niceMin; v <= niceMax + step * 1e-6; v += step) {
    ticks.push(Math.round(v / step) * step);
  }
  return { min: niceMin, max: niceMax, step, ticks };
}

const COMPACT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** Slack's tick labels: `1,200` below ten thousand, `10K`, `1.2M` and `1.5B` from there up. */
export function formatTick(value: number): string {
  return Math.abs(value) >= 10_000 ? COMPACT.format(value) : value.toLocaleString("en-US");
}

/**
 * Where Slack's chart library draws a 1px horizontal line meant for `y`: the nearest half pixel, so
 * the stroke fills exactly one pixel row, rounding up when `y` sits on a row boundary.
 */
export function crispLine(y: number): number {
  const doubled = Math.round(y * 2);
  return doubled % 2 === 1 ? doubled / 2 : (doubled + 1) / 2;
}
