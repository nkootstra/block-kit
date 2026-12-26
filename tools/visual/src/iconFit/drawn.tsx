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
/** The numbers in the script, by their names there. */
const inScript = Object.fromEntries(
  [...fontScript.matchAll(/^([A-Z][A-Z\d_, ]*) = ([-\d., ]+)$/gm)].flatMap(([, names, values]) => {
    const numbers = values!.split(", ").map(Number);
    return names!.split(", ").map((name, i) => [name, numbers[i]!]);
  }),
);
/** A character of our own font: our construction with the script's numbers, by their names in `shapes.ts`. */
function character(name: string, numbers: Record<string, string>): Drawn {
  const { units, draw } = SHAPES[name]!;
  const values = Object.entries(numbers).map(([key, constant]) => [key, inScript[constant]!]);
  return { units, content: draw(Object.fromEntries(values)) };
}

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
  "clock-character": character("clock-character", {
    x: "X",
    y: "Y",
    radius: "RADIUS",
    ring: "RING",
    handX: "HAND_X",
    handY: "HAND_Y",
    up: "HAND_UP",
    right: "HAND_RIGHT",
    hand: "HAND",
  }),
  "envelope-character": character("envelope-character", {
    x: "ENVELOPE_X",
    y: "ENVELOPE_Y",
    width: "WIDTH",
    height: "HEIGHT",
    corner: "CORNER",
    frame: "FRAME",
    flapWidth: "FLAP_WIDTH",
    flapTop: "FLAP_TOP",
    flapFoot: "FLAP_FOOT",
    flap: "FLAP",
  }),
  "link-character": character("link-character", {
    x: "LINK_X",
    y: "LINK_Y",
    beside: "BESIDE",
    radius: "LINK_RADIUS",
    far: "FAR",
    near: "NEAR",
    start: "START",
    turn: "TURN",
    stroke: "LINK",
  }),
  "search-character": character("search-character", {
    x: "SEARCH_X",
    y: "SEARCH_Y",
    radius: "GLASS",
    ring: "RIM",
    handle: "HANDLE",
    line: "SEARCH",
  }),
  connected: drawn(<ConnectedIcon />),
};
