import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BlockKitProvider } from "../context";
import { Message } from "../Message";
import { HomeTab } from "../surfaces/HomeTab";
import { Modal } from "../surfaces/Modal";
import { cpuTime } from "../test-utils";
import { readPayload } from "./markdownBudget";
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

  it("gives a message's attachments' blocks a budget of their own", () => {
    const html = renderToStaticMarkup(
      <Message
        message={{
          ts: "1.000",
          blocks: [md(MAX_MARKDOWN_LENGTH), md(10)] as never,
          attachments: [{ blocks: [md(MAX_MARKDOWN_LENGTH), md(10)] as never }],
        }}
      />,
    );
    expect(bold(html)).toBe(2);
    expect(asWritten(html)).toBe(2);
  });

  it("gives a modal's blocks a budget of their own, apart from a message on the page", () => {
    const html = renderToStaticMarkup(
      <BlockKitProvider surface="modal">
        <Message blocks={[md(MAX_MARKDOWN_LENGTH)] as never} />
        <Modal
          view={{ type: "modal", blocks: [md(MAX_MARKDOWN_LENGTH), md(10)] as never } as never}
        />
      </BlockKitProvider>,
    );
    expect(bold(html)).toBe(2);
    expect(asWritten(html)).toBe(1);
  });

  it("gives a home tab's blocks a budget of their own, apart from a message on the page", () => {
    const html = renderToStaticMarkup(
      <BlockKitProvider surface="home">
        <Message blocks={[md(MAX_MARKDOWN_LENGTH)] as never} />
        <HomeTab
          view={{ type: "home", blocks: [md(MAX_MARKDOWN_LENGTH), md(10)] as never } as never}
        />
      </BlockKitProvider>,
    );
    expect(bold(html)).toBe(2);
    expect(asWritten(html)).toBe(1);
  });

  describe("a condition block", () => {
    const shown = { conditions: [{ type: "client", op: "=", value: "desktop" }] };
    const hidden = { conditions: [{ type: "client", op: "=", value: "mobile" }] };

    it("counts the blocks it shows before the default it doesn't, however the keys are ordered", () => {
      const condition = {
        type: "condition",
        default: [md(MAX_MARKDOWN_LENGTH)],
        cases: [{ ...shown, blocks: [md(MAX_MARKDOWN_LENGTH)] }],
      };
      const html = render([condition, md(10)]);
      // The shown case spends the budget; the hidden default and the block after it are over.
      expect(bold(html)).toBe(1);
      expect(asWritten(html)).toBe(1);
    });

    it("counts a branch it doesn't show toward the budget, after the shown one", () => {
      const condition = {
        type: "condition",
        cases: [{ ...hidden, blocks: [md(MAX_MARKDOWN_LENGTH)] }],
        default: [md(10)],
      };
      const html = render([condition, md(10)]);
      // The default is shown and parsed; the hidden case spent the budget, so the last block isn't.
      expect(bold(html)).toBe(1);
      expect(asWritten(html)).toBe(1);
    });
  });

  describe("readPayload", () => {
    it("counts a block shared by two places once", () => {
      const shared = md(MAX_MARKDOWN_LENGTH / 2 + 1);
      expect(readPayload([shared, shared]).over.size).toBe(0);
    });

    it("ends on a payload that contains itself", () => {
      const block: Record<string, unknown> = md(MAX_MARKDOWN_LENGTH + 1);
      const container: Record<string, unknown> = { type: "container", child_blocks: [block] };
      (container.child_blocks as unknown[]).push(container);
      expect(readPayload([container]).over.has(block)).toBe(true);
    });

    it("gives up on a payload nested thousands deep, and counts what is above that", () => {
      let deep: unknown = md(MAX_MARKDOWN_LENGTH);
      for (let i = 0; i < 20_000; i++) deep = { child_blocks: [deep] };
      const above = md(MAX_MARKDOWN_LENGTH + 1);
      expect(readPayload([above, deep]).over.has(above)).toBe(true);
    });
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
