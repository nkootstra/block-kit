import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Blocks } from "./Blocks";
import { BlockKitProvider } from "./context";

afterEach(cleanup);

const plain = (text: string) => ({ type: "plain_text", text });
const button = (text: string, visible_to_user_ids?: string[]) => ({
  type: "button",
  action_id: text,
  text: plain(text),
  ...(visible_to_user_ids && { visible_to_user_ids }),
});

/** Draws `blocks` for the user `viewer`, or for nobody in particular. */
const show = (blocks: object[], viewer?: string) =>
  render(
    <BlockKitProvider identity={viewer === undefined ? undefined : { user: { id: viewer } }}>
      <Blocks blocks={blocks as never} />
    </BlockKitProvider>,
  );
const buttons = () => screen.queryAllByRole("button").map((el) => el.textContent);

describe("an element with visible_to_user_ids", () => {
  const actions = [
    { type: "actions", elements: [button("Approve", ["U0ADA", "U0GRACE"]), button("Read")] },
  ];

  it("shows for a user it names", () => {
    show(actions, "U0GRACE");
    expect(buttons()).toEqual(["Approve", "Read"]);
  });

  it("is left out for anyone else", () => {
    const { container } = show(actions, "U0EVE");
    expect(buttons()).toEqual(["Read"]);
    expect(container.querySelectorAll(".sbk-actions__action")).toHaveLength(1);
  });

  it("shows while the app doesn't say who is looking", () => {
    show(actions);
    expect(buttons()).toEqual(["Approve", "Read"]);
  });

  it("shows for everyone when the list is empty", () => {
    show([{ type: "actions", elements: [button("Approve", [])] }], "U0EVE");
    expect(buttons()).toEqual(["Approve"]);
  });

  it("doesn't count among the five elements an actions block shows at first", () => {
    const rest = ["One", "Two", "Three", "Four", "Five"].map((text) => button(text));
    show([{ type: "actions", elements: [button("Approve", ["U0ADA"]), ...rest] }], "U0EVE");
    expect(buttons()).toEqual(["One", "Two", "Three", "Four", "Five"]);
  });

  it("leaves no accessory beside a section", () => {
    const section = { type: "section", text: plain("Plan"), accessory: button("Edit", ["U0ADA"]) };
    const { container } = show([section], "U0EVE");
    expect(screen.getByText("Plan")).toBeTruthy();
    expect(buttons()).toEqual([]);
    expect(container.querySelector(".sbk-section--has-accessory")).toBeNull();
  });

  it("shows for everyone in a cell of a data table, as in Slack", () => {
    const cell = (text: string) => ({ type: "raw_text", text });
    show(
      [
        {
          type: "data_table",
          caption: "Approvals",
          rows: [
            [cell("Request"), cell("Action")],
            [
              cell("New laptop"),
              {
                type: "action_cell",
                element: button("Approve", ["U0ADA"]),
                fallback: cell("Someone else approves"),
              },
            ],
          ],
        },
      ],
      "U0EVE",
    );
    expect(buttons()).toContain("Approve");
    expect(screen.queryByText("Someone else approves")).toBeNull();
  });

  it("shows for everyone in an input block, with its label, as in Slack", () => {
    const boxes = {
      type: "checkboxes",
      action_id: "boxes",
      options: [{ text: plain("First"), value: "1" }],
      visible_to_user_ids: ["U0ADA"],
    };
    show([{ type: "input", label: plain("Boxes"), element: boxes }], "U0EVE");
    expect(screen.getByRole("group", { name: "Boxes" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "First" })).toBeTruthy();
  });

  it("is left out of a card, a row of context actions and beside checkboxes for someone else", () => {
    show(
      [
        {
          type: "card",
          title: plain("Card"),
          actions: [button("Edit", ["U0ADA"]), button("Open")],
        },
        {
          type: "context_actions",
          elements: [
            {
              type: "icon_button",
              action_id: "delete",
              icon: "trash",
              text: plain("Delete"),
              visible_to_user_ids: ["U0ADA"],
            },
            {
              type: "feedback_buttons",
              action_id: "feedback",
              positive_button: { text: plain("Good"), value: "good" },
              negative_button: { text: plain("Bad"), value: "bad" },
              visible_to_user_ids: ["U0ADA"],
            },
          ],
        },
        {
          type: "actions",
          elements: [
            {
              type: "checkboxes",
              action_id: "boxes",
              options: [{ text: plain("First"), value: "1" }],
              visible_to_user_ids: ["U0ADA"],
            },
            button("Save"),
          ],
        },
      ],
      "U0EVE",
    );
    expect(buttons()).toEqual(["Open", "Save"]);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
