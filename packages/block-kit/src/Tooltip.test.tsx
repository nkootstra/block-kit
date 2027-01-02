import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Tooltip } from "./Tooltip";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("<Tooltip>", () => {
  it("shows after a short hover delay and hides on leave", () => {
    render(
      <Tooltip label="Copy table">
        <button type="button">copy</button>
      </Tooltip>,
    );
    const button = screen.getByRole("button");
    fireEvent.mouseEnter(button);
    act(() => vi.advanceTimersByTime(299));
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    const tip = screen.getByRole("tooltip");
    expect(tip.textContent).toBe("Copy table");
    expect(button.getAttribute("aria-describedby")).toBe(tip.id);
    fireEvent.mouseLeave(button);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  // catalog/rich-text/kitchen-sink@poke-copy-1: Escape takes Slack's tooltip away while the
  // pointer and focus stay where they are.
  it("hides on Escape without moving the pointer or focus", () => {
    render(
      <Tooltip label="Copy">
        <button type="button">copy</button>
      </Tooltip>,
    );
    fireEvent.mouseEnter(screen.getByRole("button"));
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByRole("tooltip")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  // Block Kit Builder, 2 January 2027: a chart's or an image's menu opened with the mouse and closed
  // with Escape gives its button the focus back without the tooltip, also after an arrow key.
  describe("when Escape gives the focus back to its button", () => {
    /** jsdom has no `:hover`, and its `:focus-visible` knows nothing of keys. */
    function button({ hovered = false, focusVisible = true } = {}) {
      render(
        <Tooltip label="More actions">
          <button type="button">more</button>
        </Tooltip>,
      );
      const el = screen.getByRole("button");
      vi.spyOn(el, "matches").mockImplementation((selector: string) =>
        selector === ":hover" ? hovered : selector === ":focus-visible" && focusVisible,
      );
      return el;
    }

    it.each([[[]], [["ArrowDown"]], [["ArrowDown", "Enter"]], [["Escape", "Enter"]]])(
      "stays away after the mouse and the keys %j",
      (keys) => {
        const el = button();
        fireEvent.pointerDown(document.body);
        for (const key of [...keys, "Escape"]) fireEvent.keyDown(document.body, { key });
        act(() => el.focus());
        expect(document.activeElement).toBe(el);
        expect(screen.queryByRole("tooltip")).toBeNull();
      },
    );

    // Firefox doesn't match `:focus-visible` on that focus.
    it.each([true, false])("shows under a resting pointer, :focus-visible %j", (focusVisible) => {
      const el = button({ hovered: true, focusVisible });
      fireEvent.pointerDown(el);
      fireEvent.keyDown(document.body, { key: "Escape" });
      act(() => el.focus());
      expect(screen.getByRole("tooltip").textContent).toBe("More actions");
    });

    it("shows once Tab was pressed after the mouse", () => {
      const el = button();
      fireEvent.pointerDown(document.body);
      fireEvent.keyDown(document.body, { key: "Tab" });
      fireEvent.keyDown(document.body, { key: "Escape" });
      act(() => el.focus());
      expect(screen.getByRole("tooltip").textContent).toBe("More actions");
    });

    it("shows on the focus a later Tab brings", () => {
      const el = button();
      fireEvent.pointerDown(document.body);
      fireEvent.keyDown(document.body, { key: "Escape" });
      fireEvent.keyDown(document.body, { key: "Tab" });
      act(() => el.focus());
      expect(screen.getByRole("tooltip").textContent).toBe("More actions");
    });
  });

  it("takes Escape before a modal around it sees the key", () => {
    const taken: boolean[] = [];
    render(
      <div role="presentation" onKeyDown={(e) => taken.push(e.defaultPrevented)}>
        <Tooltip label="Copy">
          <button type="button">copy</button>
        </Tooltip>
      </div>,
    );
    const button = screen.getByRole("button");
    fireEvent.mouseEnter(button);
    act(() => vi.advanceTimersByTime(300));
    fireEvent.keyDown(button, { key: "Escape" });
    fireEvent.keyDown(button, { key: "Escape" });
    expect(taken).toEqual([true, false]);
  });

  // Safari sends a tap the events of a mouse too, and no leave until a tap elsewhere.
  it("doesn't show for a tap, and does for a mouse after it", () => {
    render(
      <Tooltip label="Details">
        <button type="button">i</button>
      </Tooltip>,
    );
    const button = screen.getByRole("button");
    const enter = (pointerType: string) => {
      fireEvent.pointerEnter(button, { pointerType });
      fireEvent.mouseEnter(button);
      act(() => vi.advanceTimersByTime(300));
      return screen.queryByRole("tooltip")?.textContent;
    };
    expect(enter("touch")).toBeUndefined();
    expect(enter("mouse")).toBe("Details");
  });

  it("never shows when the pointer leaves before the delay", () => {
    render(
      <Tooltip label="Copy table">
        <button type="button">copy</button>
      </Tooltip>,
    );
    const button = screen.getByRole("button");
    fireEvent.mouseEnter(button);
    act(() => vi.advanceTimersByTime(200));
    fireEvent.mouseLeave(button);
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("keeps the anchor's own handlers working", () => {
    const onMouseEnter = vi.fn();
    render(
      <Tooltip label="Hi">
        <button type="button" onMouseEnter={onMouseEnter}>
          x
        </button>
      </Tooltip>,
    );
    fireEvent.mouseEnter(screen.getByRole("button"));
    expect(onMouseEnter).toHaveBeenCalledTimes(1);
  });

  describe("whose label goes away under the pointer", () => {
    const ui = (label?: string) => (
      <Tooltip label={label}>
        <button type="button">Name</button>
      </Tooltip>
    );
    const wait = () => act(() => vi.advanceTimersByTime(1000));

    it("stays closed when the label comes back after the pointer left", () => {
      const { rerender } = render(ui("The whole name"));
      fireEvent.mouseEnter(screen.getByRole("button"));
      wait();
      expect(screen.getByRole("tooltip").textContent).toBe("The whole name");
      rerender(ui());
      expect(screen.queryByRole("tooltip")).toBeNull();
      fireEvent.mouseLeave(screen.getByRole("button"));
      rerender(ui("The whole name"));
      wait();
      expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("doesn't open for a hover from before the label went away", () => {
      const { rerender } = render(ui("The whole name"));
      fireEvent.mouseEnter(screen.getByRole("button"));
      rerender(ui());
      fireEvent.mouseLeave(screen.getByRole("button"));
      rerender(ui("The whole name"));
      wait();
      expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("leaves Escape to the page", () => {
      const { rerender } = render(ui("The whole name"));
      fireEvent.mouseEnter(screen.getByRole("button"));
      wait();
      rerender(ui());
      // `fireEvent` returns false when something prevented the key's default.
      expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(true);
    });
  });

  it("renders the anchor untouched when the label is empty", () => {
    render(
      <Tooltip label="">
        <button type="button">x</button>
      </Tooltip>,
    );
    fireEvent.mouseEnter(screen.getByRole("button"));
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it.each([
    ["center", 170, false],
    ["end", 140, true],
  ] as const)("places a %s-aligned tooltip at left %i", (align, left, end) => {
    // Anchor 200–240, tooltip 100 wide.
    const rect = (x: number, width: number) =>
      ({ left: x, right: x + width, width, top: 200, bottom: 232, height: 32 }) as DOMRect;
    const spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        return this.getAttribute("role") === "tooltip" ? rect(0, 100) : rect(200, 40);
      });
    render(
      <Tooltip label="More actions" align={align}>
        <button type="button">x</button>
      </Tooltip>,
    );
    fireEvent.mouseEnter(screen.getByRole("button"));
    act(() => vi.advanceTimersByTime(300));
    const tip = screen.getByRole("tooltip");
    expect(tip.style.left).toBe(`${left}px`);
    expect(tip.classList.contains("sbk-tooltip--end")).toBe(end);
    spy.mockRestore();
  });

  describe("at the edge of an 800px by 600px window", () => {
    beforeEach(() => {
      vi.stubGlobal("innerWidth", 800);
      vi.stubGlobal("innerHeight", 600);
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    /** The tooltip, `width` by 40px, of an anchor 28px high. */
    const place = (
      variant: "link" | undefined,
      width: number,
      anchor: { left: number; width: number; top?: number },
    ) => {
      const rect = (left: number, top: number, w: number, height: number) =>
        ({ left, top, width: w, height, right: left + w, bottom: top + height }) as DOMRect;
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.getAttribute("role") === "tooltip"
          ? rect(0, 0, width, 40)
          : rect(anchor.left, anchor.top ?? 300, anchor.width, 28);
      });
      render(
        <Tooltip label="Words" variant={variant}>
          <button type="button">x</button>
        </Tooltip>,
      );
      fireEvent.mouseEnter(screen.getByRole("button"));
      act(() => vi.advanceTimersByTime(300));
      const tip = screen.getByRole("tooltip");
      return {
        left: tip.style.left,
        arrow: tip.querySelector<HTMLElement>(".sbk-tooltip__arrow")!.style.left,
        above: tip.classList.contains("sbk-tooltip--top"),
      };
    };

    // The arrow is 13px wide with its tip in the middle, and a corner is rounded 8px: a tip 15px from
    // the side is the last one that stands on a straight edge.
    it.each([
      ["points at a button near the left", 400, { left: 40, width: 56 }, "3px", "65px"],
      ["points at a button near the right", 400, { left: 700, width: 56 }, "397px", "331px"],
      ["stops before the right corner", 400, { left: 772, width: 56 }, "397px", "385px"],
      ["stops before the left corner", 400, { left: -60, width: 56 }, "3px", "15px"],
      [
        "stays in the middle of a bubble narrower than two corners",
        24,
        { left: -60, width: 56 },
        "3px",
        "12px",
      ],
    ])("a link's arrow %s", (_, width, anchor, left, arrow) => {
      expect(place("link", width, anchor)).toEqual({ left, arrow, above: true });
    });

    // An ordinary tooltip's place at an edge isn't measured in Slack, so it keeps ours.
    it.each([
      ["left", { left: -400, width: 360 }, "4px"],
      ["right", { left: 772, width: 56 }, "596px"],
    ])("leaves an ordinary tooltip's arrow in its middle at the %s", (_, anchor, left) => {
      expect(place(undefined, 200, anchor)).toEqual({ left, arrow: "", above: true });
    });

    it.each([
      [undefined, 48, true],
      [undefined, 47, false],
      ["link", 51, true],
      ["link", 50, false],
    ] as const)("puts a %s tooltip of a control %ipx down above it: %s", (variant, top, above) => {
      expect(place(variant, 100, { left: 300, width: 56, top }).above).toBe(above);
    });
  });
});
