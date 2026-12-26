/** The fitted icons as the package draws them, to check them against their records and pictures. */
import { join } from "node:path";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CheckboxIcon,
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  NewWindowIcon,
  WarningIcon,
} from "../../../../packages/block-kit/src/icons";

import { SLACK_ICONS } from "../../../../packages/block-kit/src/blocks/slackIcons";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  ExpandDiagonalIcon,
  ExpandIcon,
} from "../../../../packages/block-kit/src/data/icons";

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
    content: content!.replace(/(mask id="|url\(#)[^")]*/g, "$1mask"),
  };
}

const selectStyles = await Bun.file(
  join(import.meta.dir, "../../../../packages/block-kit/src/elements/Select.css"),
).text();
const [, smallLine] = /\.sbk-select__chevron > path \{\s*stroke-width: ([\d.]+);/.exec(
  selectStyles,
)!;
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
};

/** The card's own drawing of some of them, which its recordings are compared with. */
export const IN_CARD: Record<string, Drawn> = {
  copy: inCard("copy"),
};
