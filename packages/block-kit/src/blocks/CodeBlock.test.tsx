import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CodeBlock } from "./CodeBlock";

afterEach(cleanup);

/** Each line's spans as [text, class], the number in its gutter first. */
function lines(container: HTMLElement): [string, string][][] {
  return [...container.querySelectorAll(".sbk-code-block__line")].map((line) =>
    [...line.children].map((span) => [span.textContent ?? "", span.className]),
  );
}

async function highlighted(container: HTMLElement) {
  await waitFor(() => expect(container.querySelector("[data-sbk-highlighting]")).toBeNull(), {
    timeout: 10_000,
  });
}

describe("<CodeBlock>", () => {
  it("colours a block's tokens the way Slack's code theme does", async () => {
    const { container } = render(
      <CodeBlock language="typescript" code={'const s = "hi"; // note\nlet n = 1;'} />,
    );
    await highlighted(container);
    expect(lines(container)).toEqual([
      [
        ["1", "sbk-code-block__line-number"],
        ["const s = ", ""],
        ['"', "sbk-code-block__token--punctuation"],
        ["hi", "sbk-code-block__token--string"],
        ['"', "sbk-code-block__token--punctuation"],
        [";", "sbk-code-block__token--punctuation"],
        [" ", ""],
        ["// note", "sbk-code-block__token--comment"],
      ],
      [
        ["2", "sbk-code-block__line-number"],
        ["let n = ", ""],
        ["1", "sbk-code-block__token--constant"],
        [";", "sbk-code-block__token--punctuation"],
      ],
    ]);
  });

  it("numbers each line in a gutter that screen readers skip", () => {
    const { container } = render(<CodeBlock language="typescript" code={"a\n\nb"} />);
    const numbers = [...container.querySelectorAll(".sbk-code-block__line-number")];
    expect(numbers.map((n) => n.textContent)).toEqual(["1", "2", "3"]);
    expect(numbers.map((n) => n.getAttribute("aria-hidden"))).toEqual(["true", "true", "true"]);
  });

  it("marks the block as highlighting until its colours arrive", async () => {
    const { container } = render(<CodeBlock language="javascript" code="let marked = 1;" />);
    expect(container.querySelector("pre")?.hasAttribute("data-sbk-highlighting")).toBe(true);
    await highlighted(container);
    expect(container.querySelector(".sbk-code-block__token--constant")?.textContent).toBe("1");
  });

  it("leaves a language Shiki doesn't know as plain text", async () => {
    const { container } = render(<CodeBlock language="nonesuch" code={'say "hi"'} />);
    await highlighted(container);
    expect(lines(container)).toEqual([[["1", "sbk-code-block__line-number"]]]);
    expect(container.querySelector(".sbk-code-block__line")?.textContent).toBe('1say "hi"');
  });

  it("shows a block's colours at once when it renders again", async () => {
    const code = 'const again = "yes";';
    const first = render(<CodeBlock language="typescript" code={code} />);
    await highlighted(first.container);
    first.unmount();
    const { container } = render(<CodeBlock language="typescript" code={code} />);
    expect(container.querySelector("[data-sbk-highlighting]")).toBeNull();
    expect(container.querySelector(".sbk-code-block__token--string")?.textContent).toBe("yes");
  });
});
