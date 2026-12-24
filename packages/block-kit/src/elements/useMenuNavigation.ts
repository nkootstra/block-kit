import { type KeyboardEvent, type MouseEvent, type RefObject, useEffect, useState } from "react";
import { isShortcut } from "./isShortcut";

/**
 * Whether the pointer itself moved. When a row comes to lie under a pointer at rest, browsers send
 * `mouseenter`, and WebKit `mousemove` too, without any movement. An event from a script, such as a
 * test's, has no movement either, and counts.
 */
export function hasMoved({ nativeEvent }: MouseEvent): boolean {
  return !nativeEvent.isTrusted || nativeEvent.movementX !== 0 || nativeEvent.movementY !== 0;
}

/**
 * Slack's menus and option lists keep one "active" row that follows both the pointer and the
 * arrow keys (`c-menu_item--highlighted` / `c-select_options_list__option--active`), so hover and
 * keyboard highlight share one style. Returns the active index plus handlers for the list.
 */
export function useMenuNavigation({
  open,
  count,
  initialIndex = -1,
  onChoose,
  onClose,
  onOpen,
  listRef,
  noneStop = false,
}: {
  open: boolean;
  count: number;
  initialIndex?: number;
  onChoose: (index: number) => void;
  onClose: () => void;
  /** Called when an arrow key is pressed on the closed trigger. */
  onOpen?: () => void;
  /** The scrolling list; the active row is kept in view as the keyboard moves it. */
  listRef?: RefObject<HTMLElement | null>;
  /**
   * Whether the arrow keys pass through "no row highlighted" between the last row and the first,
   * as Slack's select lists do. Its menus wrap straight from one end to the other.
   */
  noneStop?: boolean;
}) {
  const [active, setActive] = useState(-1);

  useEffect(() => {
    setActive(open ? initialIndex : -1);
    // Only reset when the menu opens or closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (active >= count) setActive(count - 1);
  }, [active, count]);

  useEffect(() => {
    const row = listRef?.current?.querySelector<HTMLElement>("[data-active]");
    row?.scrollIntoView?.({ block: "nearest" });
  }, [active, listRef]);

  function onKeyDown(e: KeyboardEvent) {
    // React also hands over the keys pressed in a dialog the menu opened, such as `confirm`'s. Those
    // are the dialog's own.
    const target = e.target as Node;
    if (!e.currentTarget.contains(target) && !listRef?.current?.contains(target)) return;
    if (isShortcut(e, { opens: !open })) return;
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        onOpen?.();
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((i) => (count === 0 ? -1 : noneStop && i === count - 1 ? -1 : (i + 1) % count));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((i) =>
          count === 0 ? -1 : noneStop && i === 0 ? -1 : i <= 0 ? count - 1 : i - 1,
        );
        break;
      case "Home":
        e.preventDefault();
        setActive(count > 0 ? 0 : -1);
        break;
      case "End":
        e.preventDefault();
        setActive(count - 1);
        break;
      case "Enter":
        if (active >= 0 && active < count) {
          e.preventDefault();
          onChoose(active);
        }
        break;
      // An open menu keeps the focus, as Slack's does (extra/fidelity/data-table/many-items@tab-column-1).
      // Let go, it would stay open where no key reaches it. A select's list closes on Tab instead, in
      // useCombobox.
      case "Tab":
        e.preventDefault();
        break;
      case "Escape":
        e.preventDefault();
        onClose();
        break;
    }
  }

  /**
   * Props for the row at `index`: pointer movement moves the highlight, like Slack's lists. A pointer
   * at rest doesn't, though the rows move under it as the arrow keys scroll the list.
   */
  function itemProps(index: number) {
    return {
      onMouseMove: (e: MouseEvent) => {
        if (hasMoved(e) && active !== index) setActive(index);
      },
      "data-active": active === index || undefined,
    };
  }

  return { active, setActive, onKeyDown, itemProps };
}
