import { Fragment, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Popover } from "../elements/Popover";
import { readText } from "../emoji/readText";
import { useMenuNavigation } from "../elements/useMenuNavigation";
import {
  CopyIcon,
  DownloadIcon,
  EllipsisVerticalIcon,
  ImageIcon,
  OpenInWindowIcon,
  TableIcon,
} from "../icons";
import { safeUrl } from "../safeUrl";
import { Tooltip } from "../Tooltip";

export interface HoverMenuItem {
  label: string;
  onSelect: () => void;
  /** Slack's 15px glyph before the label (a chart's items have one; an image's don't). */
  icon?: ReactNode;
  /** Shown greyed out: the arrow keys still reach it, but it isn't highlighted and does nothing. */
  disabled?: boolean;
  /** Draws Slack's `c-menu_separator` (a 1px line with 8px above and below) before the item. */
  separatorBefore?: boolean;
}

export interface HoverAction {
  /** Tooltip and accessible name, e.g. "Copy table". */
  label: string;
  icon: ReactNode;
  onClick?: () => void;
  /** Renders the action as a link (e.g. "Open in new window"). */
  href?: string;
  /** Opens a `c-menu` of further actions (Slack's "More actions"). */
  menu?: HoverMenuItem[];
  /** Lines the tooltip's right edge up with the button's instead of centring it. */
  tooltipAlign?: "center" | "end";
}

/**
 * Where a "More actions" menu opens: beside its button with top edges aligned (an image's, a
 * chart's), or flush below it with left edges aligned (a data table's), as Slack does.
 */
type MenuSide = "left" | "right" | "below";

/**
 * Slack's `c-message_actions__group` pinned to the top-right of a table, image or chart: a white
 * 12px-radius pill of 32px icon buttons that fades in while its host is hovered or focused.
 * The host needs the `sbk-hover-actions-host` class.
 */
export function HoverActions({
  actions,
  className,
  menuSide = "left",
}: {
  actions: HoverAction[];
  className?: string;
  menuSide?: MenuSide;
}) {
  return (
    <div className={`sbk-hover-actions${className ? ` ${className}` : ""}`} role="group">
      {actions.map((action) =>
        action.menu ? (
          <MenuAction key={action.label} action={action} items={action.menu} side={menuSide} />
        ) : (
          <Tooltip key={action.label} label={action.label} align={action.tooltipAlign}>
            {safeUrl(action.href, { image: true }) ? (
              <a
                className="sbk-hover-actions__button"
                href={safeUrl(action.href, { image: true })}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={action.label}
              >
                {action.icon}
              </a>
            ) : (
              <button
                type="button"
                className="sbk-hover-actions__button"
                aria-label={action.label}
                onClick={action.onClick}
              >
                {action.icon}
              </button>
            )}
          </Tooltip>
        ),
      )}
    </div>
  );
}

/** The menu's width and its distance from the button, measured in Block Kit Builder. */
const MENU_WIDTH = 300;
const MENU_SIDE_GAP = 4;
const BUTTON_SIZE = 32;
/** The border a data table's toolbar button draws around Slack's 28px button. */
const BORDER = 1;

/** A button that opens Slack's `c-menu` of `items`. */
export function MenuAction({
  action,
  items,
  side,
  buttonClassName = "sbk-hover-actions__button",
  tooltip = true,
}: {
  action: HoverAction;
  items: HoverMenuItem[];
  side: MenuSide;
  buttonClassName?: string;
  /** Shows `action.label` as a tooltip; a data table's toolbar buttons have none. */
  tooltip?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const offset =
    side === "below" ? BORDER : side === "right" ? BUTTON_SIZE : -(MENU_WIDTH + MENU_SIDE_GAP);
  const [offsetX, setOffsetX] = useState(offset);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const idPrefix = useId();

  function show() {
    // On a right-to-left page it opens to the other side, as its button is at the other end.
    const button = triggerRef.current;
    const mirrored = button !== null && getComputedStyle(button).direction === "rtl";
    setOffsetX(mirrored ? button.offsetWidth - MENU_WIDTH - offset : offset);
    setOpen(true);
  }

  function choose(i: number) {
    const item = items[i];
    if (!item || item.disabled) return;
    setOpen(false);
    // Slack hands focus back to the button; an action that moves it (Hide image) runs after.
    triggerRef.current?.focus();
    item.onSelect();
  }

  // Escape gives the focus back to the button once the menu has closed, so the button's tooltip
  // is back too and can show on that focus, as Slack's does for the keyboard and while the pointer
  // rests on the button (catalog/data-visualization/area-multi-series@poke-menu-1, Tooltip.tsx).
  const refocus = useRef(false);
  useEffect(() => {
    if (open || !refocus.current) return;
    refocus.current = false;
    // On the next frame: the Escape that closed the menu is still being dispatched, and the
    // tooltip, which closes on Escape, would catch it as soon as it opened.
    const frame = requestAnimationFrame(() => triggerRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const nav = useMenuNavigation({
    open,
    count: items.length,
    onChoose: choose,
    onClose: () => {
      setOpen(false);
      refocus.current = true;
    },
    onOpen: show,
    listRef,
  });

  return (
    <div className="sbk-hover-actions__menu-root" onKeyDown={nav.onKeyDown}>
      <Tooltip label={open || !tooltip ? "" : action.label} align={action.tooltipAlign}>
        <button
          ref={triggerRef}
          type="button"
          className={buttonClassName}
          aria-label={action.label}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => (open ? setOpen(false) : show())}
        >
          {action.icon}
        </button>
      </Tooltip>
      {open && (
        // Slack opens it beside the button, top edges aligned: a chart's to the right, flush with
        // the button, an image's 4px to its left. A data table's opens flush below its button:
        // Slack's is 28px inside a 1px border, where ours draws the border on the button, so the
        // menu sits 1px in from our button's left and bottom edges. It's portaled like the
        // overflow menu, so the card (which clips its content) neither cuts it off nor scrolls to
        // show it.
        <Popover
          anchorRef={triggerRef}
          onDismiss={() => setOpen(false)}
          gap={side === "below" ? -BORDER : -BUTTON_SIZE}
          offsetX={offsetX}
          onPlaced={() => listRef.current?.focus()}
        >
          <div
            className="sbk-overflow__menu sbk-hover-actions__menu"
            role="menu"
            ref={listRef}
            tabIndex={-1}
            aria-activedescendant={nav.active >= 0 ? `${idPrefix}-${nav.active}` : undefined}
          >
            {items.map((item, i) => (
              <Fragment key={item.label}>
                {item.separatorBefore ? <hr className="sbk-hover-actions__separator" /> : null}
                <div
                  id={`${idPrefix}-${i}`}
                  role="menuitem"
                  aria-disabled={item.disabled || undefined}
                  className={
                    item.disabled
                      ? "sbk-overflow__option sbk-hover-actions__item sbk-hover-actions__item--disabled"
                      : "sbk-overflow__option sbk-hover-actions__item"
                  }
                  onClick={() => choose(i)}
                  {...nav.itemProps(i)}
                >
                  {item.icon ? <span className="sbk-hover-actions__icon">{item.icon}</span> : null}
                  <span className="sbk-hover-actions__label">{item.label}</span>
                </div>
              </Fragment>
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}

/** Reads a rendered `<table>` into rows of cell text. */
export function tableRows(table: HTMLTableElement | null): string[][] {
  if (!table) return [];
  return Array.from(table.rows, (row) => Array.from(row.cells, (cell) => readText(cell).trim()));
}

const NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/**
 * A cell a spreadsheet would read as a formula (`=`, `+`, `-`, `@`, or a leading tab or carriage
 * return) gets a leading `'`, so a downloaded file can't run one. The cells come from the payload,
 * which comes from whoever wrote the message. Numbers such as `-12` stay as they are.
 */
export function neutralizeFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) && !NUMBER_RE.test(value) ? `'${value}` : value;
}

function csvCell(value: string): string {
  const cell = neutralizeFormula(value);
  return /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

export function toCsv(rows: string[][]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

/**
 * Tab-separated, for the clipboard and chart downloads. TSV has no quoting, so a tab or line break
 * inside a cell becomes a space; otherwise a cell could add cells or rows of its own, formulas
 * included, when it's pasted into a spreadsheet.
 */
function tsvCell(value: string): string {
  return neutralizeFormula(value).replace(/\r\n|[\t\r\n]/g, " ");
}

export function toTsv(rows: string[][]): string {
  return rows.map((row) => row.map(tsvCell).join("\t")).join("\n");
}

export function copyText(text: string) {
  void navigator.clipboard?.writeText(text).catch(() => {});
}

/** Saves `text` as a file via a temporary object-URL link. */
export function downloadText(filename: string, text: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Slack's table actions: "Download table" (CSV) and "Copy table" (tab-separated, pastes into
 * spreadsheets), of the text `rows` gives when one is clicked. */
export function TableActions({ rows }: { rows: () => string[][] }) {
  return (
    <HoverActions
      actions={[
        {
          label: "Download table",
          icon: <DownloadIcon />,
          onClick: () => downloadText("table.csv", toCsv(rows())),
        },
        {
          label: "Copy table",
          icon: <CopyIcon />,
          onClick: () => copyText(toTsv(rows())),
        },
      ]}
    />
  );
}

/**
 * Slack's `p-attachment_image_actions`: open the full image in a new window, plus a menu to copy
 * its link or hide it (as the caret beside its title does). An image from a `blob:` URL, which Slack
 * never has, isn't safe to open by itself, so it gets the menu only.
 */
export function ImageActions({ url, onHide }: { url: string; onHide?: () => void }) {
  const href = safeUrl(url, { image: true });
  return (
    <HoverActions
      className="sbk-hover-actions--image"
      actions={[
        ...(href ? [{ label: "Open in new window", icon: <OpenInWindowIcon />, href }] : []),
        {
          label: "More actions",
          // 20px, as Slack draws it beside the 20px Open in new window glyph; a chart's is 18px.
          icon: <EllipsisVerticalIcon width="20" height="20" />,
          // Slack's image menu button has a `top-right` tooltip; a chart's is centred.
          tooltipAlign: "end",
          menu: [
            { label: "Copy link", onSelect: () => copyText(url) },
            ...(onHide ? [{ label: "Hide image", onSelect: onHide }] : []),
          ],
        },
      ]}
    />
  );
}

/**
 * Slack's file name for a chart's data: the title with its accents dropped, lowercased, and each
 * run of other characters than letters, digits and `_` turned into a hyphen.
 */
export function chartFileName(title: string | undefined): string {
  const slug = (title ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "-")
    // Each run became one hyphen, so at most one is left at either end.
    .replace(/^-|-$/g, "");
  return `${slug || "chart"}.tsv`;
}

/**
 * A chart's "More actions" menu, as Slack lists it: "View as table" opens the data in a modal,
 * "Download chart data" saves it as a TSV, and "Copy as image" shows disabled, as in Block Kit
 * Builder. None of them reaches the app.
 */
export function ChartActions({
  rows,
  title,
  onViewTable,
}: {
  /** The chart's data as Slack tabulates it, header row first: built when it's downloaded. */
  rows: () => string[][];
  title?: string;
  onViewTable: () => void;
}) {
  return (
    <HoverActions
      className="sbk-hover-actions--chart"
      menuSide="right"
      actions={[
        {
          label: "More actions",
          icon: <EllipsisVerticalIcon />,
          menu: [
            { label: "View as table", icon: <TableIcon />, onSelect: onViewTable },
            {
              label: "Download chart data",
              icon: <DownloadIcon width="15" height="15" />,
              onSelect: () =>
                downloadText(chartFileName(title), toTsv(rows()), "text/tab-separated-values"),
            },
            {
              label: "Copy as image",
              icon: <ImageIcon />,
              separatorBefore: true,
              disabled: true,
              onSelect: () => {},
            },
          ],
        },
      ]}
    />
  );
}
