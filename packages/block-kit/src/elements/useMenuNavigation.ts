import {
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { isShortcut } from "./isShortcut";

/**
 * Whether the pointer itself moved. When a row comes to lie under a pointer at rest, browsers send
 * `mouseenter`, and WebKit `mousemove` too, without any movement. An event from a script, such as a
 * test's, has no movement either, and counts.
 */
function hasMoved({ nativeEvent }: MouseEvent): boolean {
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
  wheelClears = false,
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
  /**
   * Whether a wheel that scrolls another row under a resting pointer leaves no row highlighted, as in
   * Slack's time list (`contexts/timepicker/actions@wheel`), instead of highlighting that row.
   */
  wheelClears?: boolean;
}) {
  const [active, setActive] = useState(-1);
  // Set while the highlight is where the pointer left it, which may be out of view.
  const left = useRef(false);

  useEffect(() => {
    setActive(open ? initialIndex : -1);
    // Only reset when the menu opens or closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (active >= count) setActive(count - 1);
  }, [active, count]);

  function reveal() {
    const row = listRef?.current?.querySelector<HTMLElement>("[data-active]");
    row?.scrollIntoView?.({ block: "nearest" });
  }
  useEffect(() => {
    if (!left.current) reveal();
    left.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `reveal` only reads the list
  }, [active, listRef]);

  /** Highlights the first row as the pointer leaves the list, without scrolling to it. */
  function leaveToFirst() {
    if (count === 0) return;
    // Without a change to `active` the effect above doesn't run, which would leave `left` set.
    if (active !== 0) left.current = true;
    // Also when the first row is highlighted as drawn: the pointer may just have reached another one.
    setActive(0);
  }

  // Whether the wheel, rather than a key, last moved the rows. The highlight then goes to the row that
  // comes to lie under the pointer (`extra/fidelity/static-select/many-items@wheel`).
  const wheeled = useRef(false);
  useEffect(() => {
    if (!open) return;
    wheeled.current = false;
    const onWheel = () => {
      wheeled.current = true;
    };
    const doc = listRef?.current?.ownerDocument ?? document;
    doc.addEventListener("wheel", onWheel, { capture: true, passive: true });
    return () => doc.removeEventListener("wheel", onWheel, { capture: true });
  }, [open, listRef]);

  /**
   * Highlights a row, or none, once a pick is made. The rows may then move under a resting pointer,
   * and the one that comes to lie there isn't the wheel's doing any more.
   */
  function settle(index: number) {
    wheeled.current = false;
    setActive(index);
  }

  function onKeyDown(e: KeyboardEvent) {
    wheeled.current = false;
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

  /** Whether a pointer event on a row hands the highlight to that row. */
  const pointed = (e: MouseEvent) => hasMoved(e) || wheeled.current;

  /**
   * Props for the row at `index`: pointer movement moves the highlight, like Slack's lists. A pointer
   * at rest doesn't while the arrow keys scroll the rows under it, but does while the wheel does.
   */
  function itemProps(index: number) {
    const onPointer = (e: MouseEvent) => {
      if (!pointed(e)) return;
      setActive(wheelClears && !hasMoved(e) ? -1 : index);
    };
    return {
      onMouseEnter: onPointer,
      onMouseMove: onPointer,
      "data-active": active === index || undefined,
    };
  }

  return { active, setActive, settle, reveal, leaveToFirst, onKeyDown, pointed, itemProps };
}
