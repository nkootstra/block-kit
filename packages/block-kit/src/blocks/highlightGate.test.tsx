import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Markdown } from "./Markdown";
import { RichText } from "./RichText";

// The highlighter (and Shiki behind it) loads only for a code block that names its language. The
// stand-in records each call, so a block that never reaches it leaves `calls` empty.
const calls = vi.hoisted((): string[] => []);
vi.mock("./highlight", () => ({
  highlight: async (_code: string, language: string) => {
    calls.push(language);
    return { name: "TypeScript", lines: [[{ text: "const x = 1;" }]] };
  },
}));

afterEach(() => {
  cleanup();
  calls.length = 0;
});

const preformatted = (language?: string) => ({
  type: "rich_text",
  elements: [
    {
      type: "rich_text_preformatted",
      ...(language && { language }),
      elements: [{ type: "text", text: "const x = 1;" }],
    },
  ],
});
const markdown = (text: string) => ({ type: "markdown", text });

describe("loading the highlighter", () => {
  it("never loads it for a preformatted block without a language", async () => {
    const { container } = render(
      <RichText block={preformatted() as never} blockId="b1" index={0} />,
    );
    expect(container.querySelector(".sbk-rich-text__pre")?.textContent).toContain("const x = 1;");
    await new Promise((done) => setTimeout(done, 50));
    expect(calls).toEqual([]);
  });

  it("never loads it for a markdown code fence without a language", async () => {
    const { container } = render(
      <Markdown block={markdown("```\nconst x = 1;\n```") as never} blockId="b1" index={0} />,
    );
    expect(container.textContent).toContain("const x = 1;");
    await new Promise((done) => setTimeout(done, 50));
    expect(calls).toEqual([]);
  });

  it("loads it for a preformatted block that names its language", async () => {
    render(<RichText block={preformatted("ts") as never} blockId="b1" index={0} />);
    await waitFor(() => expect(calls).toEqual(["ts"]));
  });

  it("loads it for a markdown code fence that names its language", async () => {
    render(
      <Markdown block={markdown("```py\nconst x = 1;\n```") as never} blockId="b1" index={0} />,
    );
    await waitFor(() => expect(calls).toEqual(["py"]));
  });
});
