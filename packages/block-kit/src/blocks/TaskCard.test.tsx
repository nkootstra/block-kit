import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { BlockKitProvider } from "../context";
import { cssRule, cssRulesWith } from "../cssRule";
import type { Json } from "../types";
import { TaskCard } from "./TaskCard";

/** TaskCard's block prop is narrowed beyond `Json`; tests build plain JSON fixtures and cast in. */
function asTaskCardBlock(value: object): ComponentProps<typeof TaskCard>["block"] {
  return value as ComponentProps<typeof TaskCard>["block"];
}

function richText(text: string): Json {
  return {
    type: "rich_text",
    elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }],
  };
}

const block = {
  type: "task_card",
  task_id: "task_1",
  title: "Demonstrating Task Card Block Features",
  status: "in_progress",
  details: richText("Fetching data"),
  output: richText("This task card shows how timeline mode works"),
  sources: [
    { type: "url", url: "https://api.slack.com/a", text: "Thinking steps" },
    { type: "url", url: "https://api.slack.com/b", text: "Task card block" },
  ],
};

/** The details of extra/fidelity/task-card/rich-details, one part of each kind. */
const richDetails: Json = {
  type: "rich_text",
  elements: [
    { type: "rich_text_section", elements: [{ type: "text", text: "Checked two sources" }] },
    {
      type: "rich_text_list",
      style: "bullet",
      indent: 0,
      elements: ["The changelog", "The migration guide"].map((text) => ({
        type: "rich_text_section",
        elements: [{ type: "text", text }],
      })),
    },
    {
      type: "rich_text_preformatted",
      elements: [{ type: "text", text: "found 3 breaking changes" }],
    },
    {
      type: "rich_text_section",
      elements: [
        { type: "emoji", name: "tada" },
        { type: "text", text: " Done" },
      ],
    },
  ],
};

afterEach(cleanup);

describe("<TaskCard>", () => {
  it("starts collapsed as a single pill showing only the title", () => {
    render(<TaskCard block={asTaskCardBlock(block)} blockId="b1" index={0} />);
    expect(screen.getByText("Demonstrating Task Card Block Features")).toBeTruthy();
    expect(screen.queryByText("Fetching data")).toBeNull();
    expect(screen.getByRole("button").getAttribute("aria-expanded")).toBe("false");
  });

  it('marks a pill that expands aria-disabled="false", as Slack does', () => {
    render(<TaskCard block={asTaskCardBlock(block)} blockId="b1" index={0} />);
    expect(screen.getByRole("button").getAttribute("aria-disabled")).toBe("false");
  });

  it("expands to reveal details, output and every source link", () => {
    render(<TaskCard block={asTaskCardBlock(block)} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText("Fetching data")).toBeTruthy();
    expect(screen.getByText("This task card shows how timeline mode works")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Thinking steps" }).getAttribute("href")).toBe(
      "https://api.slack.com/a",
    );
    expect(screen.getByRole("link", { name: "Task card block" }).getAttribute("href")).toBe(
      "https://api.slack.com/b",
    );
  });

  // The same `c-link` as a plan's sources (catalog/agents/plan@expanded-focus-tab-3).
  it("gives a focused source link the shared link focus ring, with 4px corners", () => {
    const focused = cssRulesWith("base.css", ".sbk-task-card__source-link:focus-visible").join("");
    expect(focused).toContain("box-shadow: var(--sbk-focus-shadow)");
    expect(focused).toContain("outline: 2px solid");
    expect(focused).toContain("text-decoration: none");
    expect(cssRule("blocks/TaskCard.css", ".sbk-task-card__source-link:focus-visible")).toContain(
      "border-radius: 4px",
    );
  });

  it("shows a disabled, focusable pill and no caret when there is nothing to expand", () => {
    const bare = { type: "task_card", task_id: "t", title: "Bare task", status: "complete" };
    const { container } = render(<TaskCard block={asTaskCardBlock(bare)} blockId="b1" index={0} />);
    const pill = container.querySelector(".sbk-task-card__pill")!;
    expect(pill).toBe(screen.getByRole("button"));
    expect(pill.hasAttribute("disabled")).toBe(false);
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    expect(pill.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("button", { name: "Bare task" })).toBe(pill);
    expect(container.querySelector(".sbk-task-card__pill-chevron")).toBeNull();
  });

  it("sets the card in a group named Task, as Slack does", () => {
    render(<TaskCard block={asTaskCardBlock(block)} blockId="b1" index={0} />);
    expect(screen.getByRole("group", { name: "Task" }).contains(screen.getByRole("button"))).toBe(
      true,
    );
  });

  it("names its pill by the task's title and describes it by the task's status, which it only shows as an icon", () => {
    render(<TaskCard block={asTaskCardBlock(block)} blockId="b1" index={0} />);
    expect(
      screen.getByRole("button", {
        name: "Demonstrating Task Card Block Features",
        description: "in progress",
      }),
    ).toBeTruthy();
    cleanup();
    render(
      <TaskCard block={asTaskCardBlock({ ...block, status: "error" })} blockId="b1" index={0} />,
    );
    expect(screen.getByRole("button", { description: "failed" })).toBeTruthy();
    cleanup();
    render(
      <TaskCard block={asTaskCardBlock({ ...block, status: "pending" })} blockId="b1" index={0} />,
    );
    expect(screen.getByRole("button", { description: "pending" })).toBeTruthy();
  });

  it("shows the sparkle and shimmers the title while the task is in progress", () => {
    const { container } = render(
      <TaskCard block={asTaskCardBlock(block)} blockId="b1" index={0} />,
    );
    expect(
      container.querySelector(".sbk-task-card__pill-icon .sbk-status-icon--sparkle"),
    ).toBeTruthy();
    expect(container.querySelector(".sbk-task-card__pill-title--running")?.textContent).toBe(
      "Demonstrating Task Card Block Features",
    );
  });

  it("stops the shimmer once the task has finished", () => {
    for (const status of ["complete", "error"]) {
      const { container } = render(
        <TaskCard block={asTaskCardBlock({ ...block, status })} blockId="b1" index={0} />,
      );
      expect(container.querySelector(".sbk-task-card__pill-title")).toBeTruthy();
      expect(container.querySelector(".sbk-task-card__pill-title--running")).toBeNull();
      expect(container.querySelector(".sbk-status-icon--sparkle")).toBeNull();
      cleanup();
    }
  });

  it("shows a check icon when the task is complete", () => {
    const done = { ...block, status: "complete" };
    const { container } = render(<TaskCard block={asTaskCardBlock(done)} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-status-icon--complete")).toBeTruthy();
  });

  it("shows the warning icon when the task failed", () => {
    const failed = { ...block, status: "error" };
    const { container } = render(
      <TaskCard block={asTaskCardBlock(failed)} blockId="b1" index={0} />,
    );
    expect(container.querySelector(".sbk-status-icon--error")).toBeTruthy();
  });

  it.each(["details", "output"])("draws the list, code block and emoji of its %s", (part) => {
    const rich = {
      ...block,
      details: undefined,
      output: undefined,
      sources: [],
      [part]: richDetails,
    };
    render(<TaskCard block={asTaskCardBlock(rich)} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button"));
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "The changelog",
      "The migration guide",
    ]);
    expect(screen.getByText("found 3 breaking changes").tagName).toBe("PRE");
    expect(screen.getByRole("img", { name: "tada emoji" })).toBeTruthy();
    expect(screen.getByText("Checked two sources").textContent).toBe("Checked two sources");
  });

  it.each([undefined, "rich_text_table"])("keeps the text of a part with type %s", (type) => {
    const details = {
      type: "rich_text",
      elements: [{ type, elements: [{ type: "text", text: "Kept" }] }],
    };
    const rich = { ...block, sources: [], details };
    render(<TaskCard block={asTaskCardBlock(rich)} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText("Kept")).toBeTruthy();
  });

  it("draws the emoji, channel and date in a card's details and output", () => {
    const shown = (elements: object[]) => ({
      type: "rich_text",
      elements: [{ type: "rich_text_section", elements }],
    });
    const rich = {
      ...block,
      sources: [],
      details: shown([
        { type: "emoji", name: "tada" },
        { type: "text", text: " Posted in " },
        { type: "channel", channel_id: "C0123456789" },
      ]),
      output: shown([
        { type: "text", text: "Due " },
        { type: "date", timestamp: 1767261600, format: "{date_short}", fallback: "no date" },
      ]),
    };
    render(
      <BlockKitProvider timeZone="UTC" resolvers={{ channel: () => "general" }}>
        <TaskCard block={asTaskCardBlock(rich)} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("img", { name: "tada emoji" })).toBeTruthy();
    expect(screen.getByText("#general")).toBeTruthy();
    expect(screen.getByText("Jan 1, 2026")).toBeTruthy();
  });

  it("renders a link element inline within rich_text details", () => {
    const withLink = {
      ...block,
      details: {
        type: "rich_text",
        elements: [
          {
            type: "rich_text_section",
            elements: [
              { type: "text", text: "Fetching from " },
              { type: "link", url: "https://api.slack.com/partners", text: "Thinking Steps" },
            ],
          },
        ],
      },
    };
    render(<TaskCard block={asTaskCardBlock(withLink)} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("link", { name: "Thinking Steps" }).getAttribute("href")).toBe(
      "https://api.slack.com/partners",
    );
  });

  it("sets the output and sources beside a timeline dot, under the details, like Slack", () => {
    const { container } = render(
      <TaskCard block={asTaskCardBlock(block)} blockId="b1" index={0} />,
    );
    fireEvent.click(screen.getByRole("button"));
    const step = container.querySelector(".sbk-task-card__step")!;
    expect(step.querySelector(".sbk-status-icon--dot")).toBeTruthy();
    expect(step.textContent).toContain("This task card shows how timeline mode works");
    expect(step.textContent).toContain("Task card block");
    expect(step.textContent).not.toContain("Fetching data");
  });

  it("leaves out the timeline step when there are only details", () => {
    const detailsOnly = { ...block, output: undefined, sources: undefined };
    const { container } = render(
      <TaskCard block={asTaskCardBlock(detailsOnly)} blockId="b1" index={0} />,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText("Fetching data")).toBeTruthy();
    expect(container.querySelector(".sbk-task-card__step")).toBeNull();
  });
});
