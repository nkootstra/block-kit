import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Carousel } from "./Carousel";

afterEach(cleanup);

const card = (title: string) => ({
  type: "card",
  title: { type: "plain_text", text: title },
  actions: [
    {
      type: "button",
      action_id: `open_${title}`,
      text: { type: "plain_text", text: `Open ${title}` },
    },
  ],
});

function renderCarousel(titles: string[]) {
  const block = { type: "carousel", elements: titles.map(card) };
  return render(<Carousel block={block as never} blockId="b1" index={0} />);
}

/** The slide a card's title sits in. */
const slideOf = (title: string) =>
  screen.getByText(title, { exact: true }).closest("[inert], .sbk-carousel__item") as HTMLElement;
const isInert = (title: string) => slideOf(title).hasAttribute("inert");
const previous = () => screen.getByRole("button", { name: "Previous slide" });
const next = () => screen.getByRole("button", { name: "Next slide" });

describe("<Carousel>", () => {
  it("is a carousel group with a Previous and a Next slide button", () => {
    const { container } = renderCarousel(["Third"]);
    expect(container.querySelector('[role="group"][aria-roledescription="carousel"]')).toBeTruthy();
    expect(previous()).toBeTruthy();
    expect(next()).toBeTruthy();
  });

  it("shows the first card and keeps the others out of reach", () => {
    renderCarousel(["First", "Second", "Third"]);
    expect(isInert("First")).toBe(false);
    expect(isInert("Second")).toBe(true);
    expect(isInert("Third")).toBe(true);
  });

  it("dims Previous at the first card, as aria-disabled so it keeps focus", () => {
    renderCarousel(["First", "Second"]);
    expect(previous().getAttribute("aria-disabled")).toBe("true");
    expect((previous() as HTMLButtonElement).disabled).toBe(false);
    expect(next().getAttribute("aria-disabled")).toBeNull();
    previous().focus();
    expect(document.activeElement).toBe(previous());
  });

  it("moves to the next card, and back to the previous one", () => {
    renderCarousel(["First", "Second", "Third"]);
    fireEvent.click(next());
    expect(isInert("First")).toBe(true);
    expect(isInert("Second")).toBe(false);
    expect(isInert("Third")).toBe(true);
    expect(previous().getAttribute("aria-disabled")).toBeNull();

    fireEvent.click(previous());
    expect(isInert("First")).toBe(false);
    expect(isInert("Second")).toBe(true);
    expect(previous().getAttribute("aria-disabled")).toBe("true");
  });

  it("stops at the last card: Next is aria-disabled and does nothing", () => {
    renderCarousel(["First", "Second"]);
    fireEvent.click(next());
    expect(next().getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(next());
    expect(isInert("Second")).toBe(false);
    expect(isInert("First")).toBe(true);
  });

  it("does nothing from Previous on the first card", () => {
    renderCarousel(["First", "Second"]);
    fireEvent.click(previous());
    expect(isInert("First")).toBe(false);
  });

  it("disables both buttons when there is nothing to move to", () => {
    renderCarousel(["Only"]);
    expect(previous().getAttribute("aria-disabled")).toBe("true");
    expect(next().getAttribute("aria-disabled")).toBe("true");
    renderCarousel([]);
    expect(screen.getAllByRole("button", { name: "Next slide" }).length).toBe(2);
  });

  it("puts the arrows either side of the card in the tab order", () => {
    renderCarousel(["First", "Second"]);
    const order = screen
      .getAllByRole("button", { hidden: true })
      .filter((b) => !b.closest("[inert]"))
      .map((b) => b.textContent || b.getAttribute("aria-label"));
    expect(order).toEqual(["Previous slide", "Open First", "Next slide"]);
  });

  it("offsets cards before the shown one negatively and cards after it positively", () => {
    renderCarousel(["First", "Second", "Third", "Fourth"]);
    fireEvent.click(next());
    fireEvent.click(next());
    const offsets = ["First", "Second", "Third", "Fourth"].map((t) =>
      slideOf(t).style.getPropertyValue("--sbk-slide-offset"),
    );
    expect(offsets).toEqual(["-2", "-1", "0", "1"]);
  });

  it("falls back to the last card when the cards shrink below the one shown", () => {
    const element = (titles: string[]) => (
      <Carousel
        block={{ type: "carousel", elements: titles.map(card) } as never}
        blockId="b1"
        index={0}
      />
    );
    const { rerender } = render(element(["First", "Second", "Third"]));
    fireEvent.click(next());
    fireEvent.click(next());
    rerender(element(["First", "Second"]));
    expect(isInert("Second")).toBe(false);
    expect(isInert("First")).toBe(true);
    expect(next().getAttribute("aria-disabled")).toBe("true");
    expect(previous().getAttribute("aria-disabled")).toBeNull();
  });
});
