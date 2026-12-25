import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Json } from "../types";
import { Plan } from "./Plan";
import { BlockKitProvider } from "../context";
import { cssRule, cssRulesWith } from "../cssRule";

/** Plan's block prop is narrowed beyond `Json`; tests build plain JSON fixtures and cast in. */
function asPlanBlock(value: object): ComponentProps<typeof Plan>["block"] {
  return value as ComponentProps<typeof Plan>["block"];
}

/** A plan whose tasks carry the given statuses, in order. */
function planOf(...statuses: string[]) {
  return asPlanBlock({
    type: "plan",
    title: "Plan",
    tasks: statuses.map((status, i) => ({ task_id: `t${i}`, title: `Task ${i}`, status })),
  });
}

function richText(text: string): Json {
  return {
    type: "rich_text",
    elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }],
  };
}

const block = {
  type: "plan",
  plan_id: "plan_1",
  title: "Demonstrating Plan Block Features",
  tasks: [
    {
      task_id: "task_1",
      title: "Fetching data",
      status: "complete",
      details: richText("Retrieving data"),
      output: richText("Retrieved data"),
      sources: [{ type: "url", url: "https://api.slack.com/a", text: "Docs" }],
    },
    {
      task_id: "task_2",
      title: "Organizing tasks",
      status: "in_progress",
    },
    {
      task_id: "task_3",
      title: "Display progress",
      status: "pending",
    },
  ],
};

/** The details of extra/fidelity/plan/rich-details, one part of each kind. */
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

describe("<Plan>", () => {
  it("starts collapsed, showing only the title as a single pill", () => {
    render(<Plan block={asPlanBlock(block)} blockId="b1" index={0} />);
    expect(screen.getByText("Demonstrating Plan Block Features")).toBeTruthy();
    expect(screen.queryByText("Fetching data")).toBeNull();
    expect(screen.getByRole("button").getAttribute("aria-expanded")).toBe("false");
  });

  it('marks its pill and expandable task headers aria-disabled="false", as Slack does', () => {
    render(<Plan block={asPlanBlock(block)} blockId="b1" index={0} />);
    const pill = screen.getByRole("button", { name: /Demonstrating Plan/ });
    expect(pill.getAttribute("aria-disabled")).toBe("false");
    fireEvent.click(pill);
    const header = screen.getByRole("button", { name: /^Fetching data/ });
    expect(header.getAttribute("aria-disabled")).toBe("false");
  });

  it("expands to show every task with its details, output and sources", () => {
    render(<Plan block={asPlanBlock(block)} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button", { name: /Demonstrating Plan/ }));
    expect(screen.getByText("Fetching data")).toBeTruthy();
    expect(screen.getByText("Organizing tasks")).toBeTruthy();
    expect(screen.getByText("Display progress")).toBeTruthy();
    expect(screen.getByText("Retrieving data")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Docs" }).getAttribute("href")).toBe(
      "https://api.slack.com/a",
    );
  });

  it.each(["details", "output"])("draws the list, code block and emoji of a task's %s", (part) => {
    const task = { task_id: "t", title: "Read the notes", status: "complete", [part]: richDetails };
    const { container } = render(
      <Plan block={asPlanBlock({ ...block, tasks: [task] })} blockId="b1" index={0} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Demonstrating Plan/ }));
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    const content = within(container.querySelector<HTMLElement>(".sbk-plan__task-body")!);
    expect(content.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "The changelog",
      "The migration guide",
    ]);
    expect(content.getByText("found 3 breaking changes").tagName).toBe("PRE");
    expect(content.getByRole("img", { name: "tada emoji" })).toBeTruthy();
    expect(content.getByText("Checked two sources").textContent).toBe("Checked two sources");
  });

  it.each([undefined, "rich_text_table"])("keeps the text of a part with type %s", (type) => {
    const details = {
      type: "rich_text",
      elements: [{ type, elements: [{ type: "text", text: "Kept" }] }],
    };
    const rich = { task_id: "t", title: "Read the notes", status: "complete", details };
    render(<Plan block={asPlanBlock({ ...block, tasks: [rich] })} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText("Kept")).toBeTruthy();
  });

  it("draws the emoji, channel and date in a task's details and output", () => {
    const shown = (elements: object[]) => ({
      type: "rich_text",
      elements: [{ type: "rich_text_section", elements }],
    });
    const rich = {
      task_id: "t",
      title: "Tell the team",
      status: "complete",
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
        <Plan block={asPlanBlock({ ...block, tasks: [rich] })} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("img", { name: "tada emoji" })).toBeTruthy();
    expect(screen.getByText("#general")).toBeTruthy();
    expect(screen.getByText("Jan 1, 2026")).toBeTruthy();
  });

  it("collapses again on a second click", () => {
    render(<Plan block={asPlanBlock(block)} blockId="b1" index={0} />);
    const pill = screen.getByRole("button", { name: /Demonstrating Plan/ });
    fireEvent.click(pill);
    fireEvent.click(pill);
    expect(screen.queryByText("Fetching data")).toBeNull();
  });

  it("keeps the tasks on screen while it animates shut, like Slack's height transition", () => {
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = ".sbk-collapse { transition-duration: 0.25s; }";
    // jsdom lays nothing out, and content without a height has nothing to slide.
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(120);
    try {
      render(<Plan block={asPlanBlock(block)} blockId="b1" index={0} />);
      const pill = screen.getByRole("button", { name: /Demonstrating Plan/ });
      fireEvent.click(pill);
      fireEvent.click(pill);
      const list = screen.getByText("Fetching data").closest(".sbk-collapse")!;
      expect(list).toBeTruthy();
      fireEvent.transitionEnd(list, { propertyName: "height" });
      expect(screen.queryByText("Fetching data")).toBeNull();
    } finally {
      height.mockRestore();
      style.remove();
    }
  });

  it("shows each task's details open, and hides them instantly when its header is pressed", () => {
    render(<Plan block={asPlanBlock(block)} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button", { name: /Demonstrating Plan/ }));
    const header = screen.getByRole("button", { name: /^Fetching data/ });
    expect(header.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(header);
    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Retrieving data")).toBeNull();
    expect(screen.queryByRole("link", { name: "Docs" })).toBeNull();

    fireEvent.click(header);
    expect(screen.getByText("Retrieving data")).toBeTruthy();
  });

  it("shows a task with nothing to reveal as a plain header, not as a button that says it is expanded", () => {
    render(<Plan block={asPlanBlock(block)} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button", { name: /Demonstrating Plan/ }));
    expect(screen.queryByRole("button", { name: /Organizing tasks/ })).toBeNull();
    const bare = screen.getByText("Organizing tasks").closest(".sbk-plan__task-header")!;
    expect(bare.tagName).toBe("DIV");
    expect(bare.hasAttribute("tabindex")).toBe(false);
    expect(bare.hasAttribute("aria-expanded")).toBe(false);
    expect(bare.hasAttribute("aria-disabled")).toBe(false);
    expect(bare.querySelector(".sbk-plan__task-caret")).toBeNull();
    expect(
      screen.getByRole("button", { name: /^Fetching data/ }).querySelector(".sbk-plan__task-caret"),
    ).toBeTruthy();
  });

  it("announces each task's status, which the timeline only shows as an icon", () => {
    render(
      <Plan
        block={asPlanBlock({
          ...block,
          tasks: [
            ...block.tasks,
            { task_id: "task_4", title: "Publish", status: "error", details: richText("Oops") },
          ],
        })}
        blockId="b1"
        index={0}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Demonstrating Plan/ }));
    expect(
      screen.getByRole("button", { name: "Fetching data", description: "complete" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Publish", description: "failed" })).toBeTruthy();
    // A task with nothing to reveal has no button; its list item carries the status.
    expect(
      screen.getByRole("listitem", { name: "Organizing tasks", description: "in progress" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("listitem", { name: "Display progress", description: "pending" }),
    ).toBeTruthy();
  });

  it("names each task by its title and describes it by its status and what it holds, as Slack does", () => {
    render(<Plan block={asPlanBlock(block)} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button", { name: /Demonstrating Plan/ }));
    expect(
      screen.getByRole("listitem", {
        name: "Fetching data",
        description: "complete Retrieving data Retrieved data Docs",
      }),
    ).toBeTruthy();
    expect(screen.getByRole("listitem", { name: "Organizing tasks" })).toBeTruthy();
  });

  it("names its pill by the plan's title and describes it by the plan's overall status", () => {
    render(<Plan block={planOf("complete", "error")} blockId="b1" index={0} />);
    const name = "Plan";
    expect(screen.getByRole("button", { name, description: "failed" })).toBeTruthy();
    cleanup();
    render(<Plan block={planOf("complete", "pending")} blockId="b1" index={0} />);
    expect(screen.getByRole("button", { name, description: "in progress" })).toBeTruthy();
    cleanup();
    render(<Plan block={planOf("complete")} blockId="b1" index={0} />);
    expect(screen.getByRole("button", { name, description: "complete" })).toBeTruthy();
  });

  it("sets the plan in a group named Plan, as Slack does", () => {
    const block = asPlanBlock({ type: "plan", title: "Ship the release", tasks: [] });
    render(<Plan block={block} blockId="b1" index={0} />);
    const group = screen.getByRole("group", { name: "Plan" });
    expect(group.contains(screen.getByRole("button", { name: "Ship the release" }))).toBe(true);
  });

  it("keeps the status text out of sight, so the plan looks the same", () => {
    const { container } = render(<Plan block={planOf("complete")} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button", { name: /Plan/ }));
    const hidden = container.querySelectorAll(".sbk-visually-hidden");
    expect([...hidden].map((el) => el.textContent)).toEqual(["complete", "complete"]);
  });

  it("treats the plan as in progress overall when any task is still running", () => {
    const { container } = render(<Plan block={asPlanBlock(block)} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-status-icon--sparkle")).toBeTruthy();
  });

  it("treats a plan with only complete tasks as complete overall", () => {
    const allDone = {
      ...block,
      tasks: block.tasks.map((t) => ({ ...t, status: "complete" })),
    };
    const { container } = render(<Plan block={asPlanBlock(allDone)} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-status-icon--complete")).toBeTruthy();
    expect(container.querySelector(".sbk-status-icon--sparkle")).toBeNull();
  });
  it("keeps the sparkle while any task is unfinished, even after one failed", () => {
    const { container } = render(
      <Plan block={planOf("complete", "error", "pending")} blockId="b1" index={0} />,
    );
    expect(container.querySelector(".sbk-status-icon--sparkle")).toBeTruthy();
  });

  it("shows the check once every task is complete", () => {
    const { container } = render(<Plan block={planOf("complete")} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-plan__pill-icon .sbk-status-icon--complete")).toBeTruthy();
  });

  it("shimmers the pill's title while the plan runs, and stops once it has finished", () => {
    const { container } = render(
      <Plan block={planOf("complete", "in_progress")} blockId="b1" index={0} />,
    );
    expect(container.querySelector(".sbk-plan__pill-title--running")?.textContent).toBe("Plan");
    cleanup();
    const done = render(<Plan block={planOf("complete", "error")} blockId="b1" index={0} />);
    expect(done.container.querySelector(".sbk-plan__pill-title")?.textContent).toBe("Plan");
    expect(done.container.querySelector(".sbk-plan__pill-title--running")).toBeNull();
  });

  it("marks only the running step on the timeline with the sparkle", () => {
    const { container } = render(
      <Plan block={planOf("complete", "in_progress", "pending")} blockId="b1" index={0} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Plan/ }));
    const icons = [...container.querySelectorAll(".sbk-plan__task-icon .sbk-status-icon")];
    expect(icons.map((icon) => icon.classList.contains("sbk-status-icon--sparkle"))).toEqual([
      false,
      true,
      false,
    ]);
  });

  it("shows the warning icon once every task has finished and one failed", () => {
    const { container } = render(
      <Plan block={planOf("complete", "error")} blockId="b1" index={0} />,
    );
    expect(container.querySelector(".sbk-status-icon--error")).toBeTruthy();
  });

  it("marks finished and waiting steps with a small timeline dot, like Slack", () => {
    const { container } = render(
      <Plan block={planOf("complete", "pending")} blockId="b1" index={0} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Plan/ }));
    const icons = container.querySelectorAll(".sbk-plan__task-icon .sbk-status-icon--dot");
    expect(icons).toHaveLength(2);
  });
});

describe("expanded tasks", () => {
  afterEach(cleanup);

  it("are list items that take keyboard focus, as Slack's do", () => {
    render(<Plan block={planOf("complete", "in_progress")} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button", { name: /Plan/ }));
    const tasks = screen.getAllByRole("listitem");
    expect(tasks).toHaveLength(2);
    for (const task of tasks) {
      task.focus();
      expect(document.activeElement).toBe(task);
    }
  });
});

describe("plan and task card styles", () => {
  it("keeps a focused pill's 12px corners, as Slack does", () => {
    expect(cssRule("blocks/Plan.css", ".sbk-plan__pill")).toContain("border-radius: 12px");
    expect(cssRule("blocks/Plan.css", ".sbk-plan__pill:focus-visible")).not.toContain(
      "border-radius",
    );
    expect(cssRule("blocks/TaskCard.css", ".sbk-task-card__pill")).toContain("border-radius: 12px");
    expect(cssRule("blocks/TaskCard.css", ".sbk-task-card__pill:focus-visible")).not.toContain(
      "border-radius",
    );
  });

  // Slack's source link is a `c-link`: keyboard focus draws the shared ring (1px plus a 5px halo)
  // with 4px corners and no underline, not the browser's outline
  // (catalog/agents/plan@expanded-focus-tab-3).
  it("gives a focused source link the shared link focus ring, with 4px corners", () => {
    const focused = cssRulesWith("base.css", ".sbk-plan__task-source-link:focus-visible").join("");
    expect(focused).toContain("box-shadow: var(--sbk-focus-shadow)");
    expect(focused).toContain("outline: 2px solid");
    expect(focused).toContain("text-decoration: none");
    expect(cssRule("blocks/Plan.css", ".sbk-plan__task-source-link:focus-visible")).toContain(
      "border-radius: 4px",
    );
  });

  it("leaves a running title as plain text until the shimmer animates", () => {
    const title = cssRule(
      "blocks/Plan.css",
      ".sbk-plan__pill-title--running,\n.sbk-task-card__pill-title--running",
    );
    expect(title).toContain("background-clip: text");
    expect(title).not.toContain("text-fill-color");
    // The keyframes' first frame: the animation is what hides the text's own fill.
    expect(cssRule("blocks/Plan.css", "@keyframes sbk-shimmer")).toContain(
      "-webkit-text-fill-color: transparent",
    );
  });
});
