import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Message } from "../Message";
import { cpuTime } from "../test-utils";
import { MAX_MARKDOWN_LENGTH } from "./markdownParse";

/** A markdown block of exactly `length` characters whose first word is bold when it is parsed. */
function md(length: number, id?: string) {
  return {
    type: "markdown",
    ...(id ? { block_id: id } : {}),
    text: `**bold** ${"a".repeat(length - 9)}`,
  };
}

function render(blocks: unknown[]): string {
  return renderToStaticMarkup(<Message blocks={blocks as never} />);
}

const bold = (html: string) => html.match(/<b>bold<\/b>/g)?.length ?? 0;
const asWritten = (html: string) => html.match(/\*\*bold\*\* /g)?.length ?? 0;

describe("the markdown budget of a payload", () => {
  it("parses blocks that together fit the budget exactly", () => {
    const html = render([md(MAX_MARKDOWN_LENGTH / 2), md(MAX_MARKDOWN_LENGTH / 2)]);
    expect(bold(html)).toBe(2);
    expect(asWritten(html)).toBe(0);
  });

  it("shows the block that takes the total one character past the budget as written", () => {
    const html = render([md(MAX_MARKDOWN_LENGTH / 2), md(MAX_MARKDOWN_LENGTH / 2 + 1)]);
    expect(bold(html)).toBe(1);
    expect(asWritten(html)).toBe(1);
  });

  it("shows every block after the budget is spent as written, however small", () => {
    const html = render([md(MAX_MARKDOWN_LENGTH), md(10), md(10)]);
    expect(bold(html)).toBe(1);
    expect(asWritten(html)).toBe(2);
  });

  it("spends the budget over many small blocks, in order", () => {
    const blocks = Array.from({ length: 50 }, () => md(300));
    // 40 blocks of 300 are 12,000 characters: the next 10 are over.
    const html = render(blocks);
    expect(bold(html)).toBe(40);
    expect(asWritten(html)).toBe(10);
  });

  it("shows a single block over the limit as written, as it always has", () => {
    const html = render([md(MAX_MARKDOWN_LENGTH + 1)]);
    expect(bold(html)).toBe(0);
    expect(asWritten(html)).toBe(1);
  });

  it("counts blocks nested in a container or a callout toward the same budget", () => {
    const html = render([
      md(MAX_MARKDOWN_LENGTH / 2),
      { type: "container", child_blocks: [md(MAX_MARKDOWN_LENGTH / 2)] },
      { type: "callout", child_blocks: [md(10)] },
    ]);
    expect(bold(html)).toBe(2);
    expect(asWritten(html)).toBe(1);
  });

  it("does not count other blocks' text", () => {
    const html = render([
      { type: "section", text: { type: "mrkdwn", text: "x".repeat(MAX_MARKDOWN_LENGTH) } },
      md(MAX_MARKDOWN_LENGTH),
    ]);
    expect(bold(html)).toBe(1);
  });

  it("gives each render its own budget", () => {
    const blocks = [md(MAX_MARKDOWN_LENGTH)];
    expect(bold(render(blocks))).toBe(1);
    expect(bold(render(blocks))).toBe(1);
    expect(bold(render([md(MAX_MARKDOWN_LENGTH)]))).toBe(1);
  });

  it("gives two messages on one page a budget each", () => {
    const html = renderToStaticMarkup(
      <>
        <Message blocks={[md(MAX_MARKDOWN_LENGTH)] as never} />
        <Message blocks={[md(MAX_MARKDOWN_LENGTH)] as never} />
      </>,
    );
    expect(bold(html)).toBe(2);
  });

  it("follows the payload when blocks are added, removed or resized between renders", () => {
    const blocks: unknown[] = [md(MAX_MARKDOWN_LENGTH)];
    expect(bold(render(blocks))).toBe(1);
    blocks.push(md(10));
    expect(asWritten(render(blocks))).toBe(1);
    blocks.pop();
    expect(asWritten(render(blocks))).toBe(0);
    blocks[0] = md(100);
    blocks.push(md(MAX_MARKDOWN_LENGTH - 100));
    expect(bold(render(blocks))).toBe(2);
  });

  it("is spent by a block placed before, not after, in the payload", () => {
    const html = render([md(10), md(MAX_MARKDOWN_LENGTH - 9)]);
    expect(bold(html)).toBe(1);
    expect(asWritten(html)).toBe(1);
  });

  it("costs 50 blocks of the worst input about what one costs", () => {
    const text = ("- a\n" + "  - b\n").repeat(1500).slice(0, MAX_MARKDOWN_LENGTH);
    const timed = (count: number) => {
      const blocks = Array.from({ length: count }, () => ({ type: "markdown", text }));
      return cpuTime(() => render(blocks));
    };
    const one = Math.min(timed(1), timed(1));
    // Each of 50 blocks that parsed took as long as one: 40 times as long in all, not 1.5.
    expect(timed(50)).toBeLessThan(one * 12);
  }, 60_000);
});
