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
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(300));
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
});
