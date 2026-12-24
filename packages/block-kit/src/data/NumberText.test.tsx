import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { NumberText } from "./NumberText";

afterEach(cleanup);

describe("<NumberText>", () => {
  it.each(["-2", "+5%", "−3.5", "-$1,200", "$-3", "(12)", "1.5M", "-5 kg", "2026-12-24"])(
    "keeps %s from left to right",
    (text) => {
      const { container } = render(<NumberText text={text} />);
      expect(container.innerHTML).toBe(`<span dir="ltr">${text}</span>`);
    },
  );

  it.each(["Ada", "Q3 -2", "", "-", "3 משימות", "-٣", "٪5", "٣ مهام", "שלום 3"])(
    "leaves %j to the page",
    (text) => {
      const { container } = render(<NumberText text={text} />);
      expect(container.innerHTML).toBe(text);
    },
  );
});
