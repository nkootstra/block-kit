/** The fitted icons as the package draws them, to check them against their records and pictures. */
import { join } from "node:path";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CheckboxIcon,
  CalendarIcon,
  ChevronDownIcon,
  ClockIcon,
  CopyIcon,
  DownloadIcon,
  NewWindowIcon,
  PlugIcon,
  TrashIcon,
  WarningIcon,
} from "../../../../packages/block-kit/src/icons";

import { SLACK_ICONS } from "../../../../packages/block-kit/src/blocks/slackIcons";

import { ConnectedIcon } from "../../../../packages/block-kit/src/blocks/AuthProvider";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  ExpandDiagonalIcon,
  ExpandIcon,
} from "../../../../packages/block-kit/src/data/icons";

import { SHAPES } from "./shapes";

export interface Drawn {
  /** The side of the drawing's box, in its own units. */
  units: number;
  /** What is in the svg. */
  content: string;
}

function drawn(icon: ReactElement): Drawn {
  let [, attributes, content] = /^<svg([^>]*)>(.*)<\/svg>$/.exec(renderToStaticMarkup(icon))!;
  // Some set their line on the svg, others in it.
  const line = /stroke="/.test(attributes!)
    ? attributes!.replace(/ (?:viewBox|width|height|class|style|aria-\w+)="[^"]*"/g, "")
    : undefined;
  if (line) content = `<g${line}>${content}</g>`;
  return {
    units: Number(/viewBox="0 0 (\d+) \1"/.exec(attributes!)![1]),
    // React names a mask by where it is in the page.
    content: content!
      .replace(/(mask id="|url\(#)[^")]*/g, "$1mask")
      // Its color comes from the page's CSS.
      .replace('class="sbk-auth-provider__check"', 'stroke="var(--background)"'),
  };
}

const selectStyles = await Bun.file(
  join(import.meta.dir, "../../../../packages/block-kit/src/elements/Select.css"),
).text();
const [, smallLine] = /\.sbk-select__chevron > path \{\s*stroke-width: ([\d.]+);/.exec(
  selectStyles,
)!;
/** How far down a stylesheet moves an icon. */
export async function downIn(css: string, selector: string) {
  const styles = await Bun.file(
    join(import.meta.dir, "../../../../packages/block-kit/src/elements", css),
  ).text();
  const rule = styles.slice(styles.indexOf(`\n${selector} {`));
  return Number(/^[^}]*translateY\((-?[\d.]+)px\)/.exec(rule)![1]);
}

/** The numbers our CSS moves an icon with, by their names in `shapes.ts`. */
export const DOWN: Record<string, Record<string, number>> = {
  clock: {
    down15: await downIn("DateTimePicker.css", ".sbk-datetimepicker__icon svg"),
    down13: await downIn("TimePicker.css", ".sbk-timepicker__icon svg"),
  },
};

const fontScript = await Bun.file(
  join(import.meta.dir, "../../../../packages/block-kit/build/icon-fonts.py"),
).text();
/** The numbers the script draws our font's clock with, by their names in `shapes.ts`. */
const inFont = Object.fromEntries(
  ["X, Y, RADIUS, RING", "HAND_X, HAND_Y, HAND_UP, HAND_RIGHT, HAND"].flatMap((names) => {
    const values = fontScript.split(`\n${names} = `)[1]!.split("\n")[0]!.split(", ");
    return names.split(", ").map((name, i) => [name, Number(values[i])]);
  }),
);

const arrow = drawn(<ChevronDownIcon />);

const inCard = (name: string) =>
  drawn(
    <svg viewBox="0 0 20 20" fill="none">
      {SLACK_ICONS[name]}
    </svg>,
  );

/** By their names in `shapes.ts`. */
export const DRAWN: Record<string, Drawn> = {
  "chevron-down": arrow,
  "chevron-down-13px": {
    ...arrow,
    content: arrow.content.replace(/stroke-width="[^"]*"/, `stroke-width="${smallLine}"`),
  },
  "calendar-corner": drawn(<CalendarIcon />),
  download: drawn(<DownloadIcon />),
  "checkbox-checked": drawn(<CheckboxIcon checked />),
  copy: drawn(<CopyIcon />),
  warning: drawn(<WarningIcon />),
  "new-window": drawn(<NewWindowIcon />),
  "arrow-up": drawn(<ArrowUpIcon />),
  "arrow-down": drawn(<ArrowDownIcon />),
  expand: drawn(<ExpandIcon />),
  "expand-diagonal": drawn(<ExpandDiagonalIcon />),
  "card-download": inCard("download"),
  "card-new-window": inCard("new-window"),
  plug: drawn(<PlugIcon />),
  trash: drawn(<TrashIcon />),
  "card-email": inCard("email"),
  "card-info": inCard("info"),
  "card-refine": inCard("refine"),
  "card-caret-left": inCard("caret-left"),
  "card-caret-right": inCard("caret-right"),
  "card-screen": inCard("screen"),
  "card-trash": inCard("trash"),
  "card-refresh": inCard("refresh"),
  "card-bot": inCard("bot"),
  "card-help": inCard("help"),
  "card-sparkle": inCard("sparkle"),
  "card-star": inCard("star"),
  "card-key": inCard("key"),
  "card-eye-open": inCard("eye-open"),
  clock: drawn(<ClockIcon />),
  "clock-character": {
    units: 20,
    content: SHAPES["clock-character"]!.draw({
      x: inFont.X!,
      y: inFont.Y!,
      radius: inFont.RADIUS!,
      ring: inFont.RING!,
      handX: inFont.HAND_X!,
      handY: inFont.HAND_Y!,
      up: inFont.HAND_UP!,
      right: inFont.HAND_RIGHT!,
      hand: inFont.HAND!,
    }),
  },
  connected: drawn(<ConnectedIcon />),
};
