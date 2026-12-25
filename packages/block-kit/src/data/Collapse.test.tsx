import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Collapse } from "./Collapse";

afterEach(() => {
  cleanup();
  document.head.innerHTML = "";
  vi.restoreAllMocks();
});

/** The slide's stylesheet, and the heights a browser would measure: jsdom lays nothing out. */
function slides({ now, content }: { now: number; content: number }) {
  const style = document.createElement("style");
  style.textContent = ".sbk-collapse { transition-duration: 0.25s; }";
  document.head.append(style);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(now);
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(content);
}

describe("<Collapse>", () => {
  it("makes closing content inert until the transition ends, on React 18 and 19", () => {
    slides({ now: 120, content: 120 });
    const { rerender } = render(
      <Collapse open>
        <button type="button">Inside</button>
      </Collapse>,
    );
    const region = screen.getByRole("button").parentElement as HTMLElement;
    expect(region.hasAttribute("inert")).toBe(false);

    rerender(
      <Collapse open={false}>
        <button type="button">Inside</button>
      </Collapse>,
    );
    expect(region.hasAttribute("inert")).toBe(true);

    rerender(
      <Collapse open>
        <button type="button">Inside</button>
      </Collapse>,
    );
    expect(region.hasAttribute("inert")).toBe(false);
  });

  it("keeps no fixed height when it's opened again before the slide shut got going", () => {
    slides({ now: 120, content: 120 });
    const { rerender } = render(<Collapse open>Inside</Collapse>);
    rerender(<Collapse open={false}>Inside</Collapse>);
    expect(screen.getByText("Inside").style.height).toBe("0px");
    rerender(<Collapse open>Inside</Collapse>);
    expect(screen.getByText("Inside").style.height).toBe("");
  });

  it("hides its content when it's closed again before the slide open got going", () => {
    slides({ now: 0, content: 120 });
    const content = (open: boolean) => (
      <Collapse open={open} keepMounted>
        Inside
      </Collapse>
    );
    const { rerender } = render(content(false));
    rerender(content(true));
    expect(screen.getByText("Inside").hidden).toBe(false);
    rerender(content(false));
    expect(screen.getByText("Inside").hidden).toBe(true);
    expect(screen.getByText("Inside").style.height).toBe("");
  });
});
