import { App, LogLevel } from "@slack/bolt";
import type { AnyBlock } from "@slack/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ViewLike } from "../index";
import { readFileSync } from "node:fs";
import { authProviderElement } from "../blocks/authProviderElement";
import { CHARACTER_DISPATCH_DELAY } from "../elements/characterDispatch";
import { isVisibleTo as drawnFor } from "../elements/useVisibleTo";
import { CHARACTER_DELAY, DEFAULT_MIN_QUERY_LENGTH, SLACK_ID, SUGGESTION_DELAY } from "./drivers";
import { click as press } from "./dom";
import { type Hit, isVisibleTo, walk } from "./locate";
import { MAX_STACK } from "./render";
import {
  boltTransport,
  cleanup,
  renderBlocks,
  renderView,
  SubmitBlockedError,
  sendToBolt,
} from "./index";

// Vitest here has no global afterEach, so the entry can't register its own cleanup.
afterEach(cleanup);

const text = (value: string) => ({ type: "plain_text" as const, text: value });
const option = (label: string, value: string) => ({ text: text(label), value });

const approval: AnyBlock[] = [
  { type: "section", block_id: "intro", text: { type: "mrkdwn", text: "*Deploy* to production?" } },
  {
    type: "actions",
    block_id: "decision",
    elements: [
      {
        type: "button",
        action_id: "approve",
        text: text("Approve"),
        value: "yes",
        style: "primary",
      },
      {
        type: "button",
        action_id: "deny",
        text: text("Deny"),
        value: "no",
        style: "danger",
        confirm: {
          title: text("Sure?"),
          text: text("This stops the deploy."),
          confirm: text("Stop it"),
          deny: text("Keep going"),
        },
      },
    ],
  },
];

/** An actions block with one "go" button labelled `label`. */
const goButton = (label: string) => ({
  type: "actions",
  elements: [{ type: "button", action_id: "go", text: text(label) }],
});

/** A container that starts collapsed. */
const collapsed = (block_id: string, ...child_blocks: object[]) => ({
  type: "container",
  block_id,
  title: text(block_id),
  is_collapsible: true,
  default_collapsed: true,
  child_blocks,
});

/** A card with an Open button whose action_id is `<id>_open`. */
const openCard = (id: string, label: string) => ({
  type: "card",
  block_id: id,
  body: { type: "mrkdwn", text: label },
  actions: [{ type: "button", action_id: `${id}_open`, text: text("Open") }],
});

describe("renderBlocks", () => {
  it("clicks a button by action_id and records Slack's block_actions payload", async () => {
    const ui = renderBlocks(approval);
    const sent = await ui.click("approve");

    expect(sent).toHaveLength(1);
    expect(ui.lastAction).toMatchObject({
      type: "button",
      action_id: "approve",
      block_id: "decision",
      value: "yes",
      style: "primary",
      text: { type: "plain_text", text: "Approve", emoji: true },
    });
    expect(ui.lastPayload).toMatchObject({
      type: "block_actions",
      user: { id: "U00000000" },
      container: {
        type: "message",
        message_ts: "1700000000.000100",
        channel_id: "C0000000000",
        is_ephemeral: false,
      },
      actions: [{ action_id: "approve" }],
    });
  });

  it("sends an action for each click on the same button", async () => {
    const ui = renderBlocks(approval);
    await ui.click("approve");
    await ui.click("approve");
    expect(ui.actions).toHaveLength(2);
  });

  it("sends an action for each click on the same button with fake timers", async () => {
    vi.useFakeTimers();
    try {
      const ui = renderBlocks(approval);
      await ui.click("approve");
      await ui.click("approve");
      expect(ui.actions).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clicks by label, and stamps the identity it's given", async () => {
    const ui = renderBlocks(approval, {
      identity: { user: { id: "U0123456789", username: "ada" } },
      channelId: "C0123456789",
    });
    await ui.click("Approve");
    expect(ui.lastPayload).toMatchObject({
      user: { id: "U0123456789" },
      container: { channel_id: "C0123456789" },
    });
  });

  it("accepts a confirmation dialog by default, and sends nothing when it's denied", async () => {
    const ui = renderBlocks(approval);
    expect(await ui.click("deny", { confirm: false })).toEqual([]);
    expect(ui.actions).toHaveLength(0);

    await ui.click("deny");
    expect(ui.lastAction).toMatchObject({ action_id: "deny", value: "no" });
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it("says which action_ids exist when a target matches nothing", async () => {
    const ui = renderBlocks(approval);
    await expect(ui.click("approve_all")).rejects.toThrow(
      'No element matches "approve_all". The action_ids on this surface: approve, deny.',
    );
  });

  it("asks for a block_id when an action_id is used twice", async () => {
    const ui = renderBlocks([
      {
        type: "actions",
        block_id: "a",
        elements: [{ type: "button", action_id: "go", text: text("Go") }],
      },
      {
        type: "actions",
        block_id: "b",
        elements: [{ type: "button", action_id: "go", text: text("Go") }],
      },
    ]);
    await expect(ui.click("go")).rejects.toThrow(/2 elements match "go"/);
    await ui.click({ actionId: "go", blockId: "b" });
    expect(ui.lastAction).toMatchObject({ block_id: "b" });
  });

  it("refuses an interaction the element doesn't have", async () => {
    const ui = renderBlocks(approval);
    await expect(ui.type("approve", "hi")).rejects.toThrow(/Can't type into the button "approve"/);
  });

  it("refuses a disabled element, whose press would send nothing", async () => {
    const disabled = { action_id: "go", disabled: true };
    const ui = renderBlocks([
      {
        type: "actions",
        block_id: "a",
        elements: [{ type: "button", text: text("Go"), ...disabled }],
      },
      {
        type: "actions",
        block_id: "b",
        elements: [{ type: "overflow", options: [option("Edit", "edit")], ...disabled }],
      },
    ] as AnyBlock[]);
    await expect(ui.click({ actionId: "go", blockId: "a" })).rejects.toThrow(
      'The button "go" is disabled',
    );
    await expect(ui.select({ actionId: "go", blockId: "b" }, "edit")).rejects.toThrow(
      'The overflow "go" is disabled',
    );
    expect(ui.payloads).toEqual([]);
  });

  it("picks from static selects, overflow menus, radio buttons and checkboxes", async () => {
    const ui = renderBlocks([
      {
        type: "actions",
        block_id: "controls",
        elements: [
          {
            type: "static_select",
            action_id: "priority",
            placeholder: text("Priority"),
            options: [option("Low", "low"), option("High", "high")],
          },
          {
            type: "multi_static_select",
            action_id: "labels",
            placeholder: text("Labels"),
            options: [option("Bug", "bug"), option("Docs", "docs"), option("UI", "ui")],
          },
          {
            type: "overflow",
            action_id: "more",
            options: [option("Edit", "edit"), option("Archive", "archive")],
          },
        ],
      },
      {
        type: "actions",
        block_id: "choices",
        elements: [
          {
            type: "radio_buttons",
            action_id: "size",
            options: [option("Small", "s"), option("Large", "l")],
          },
          {
            type: "checkboxes",
            action_id: "notify",
            options: [option("Email", "email"), option("SMS", "sms")],
          },
        ],
      },
    ]);

    await ui.select("priority", "high");
    expect(ui.lastAction).toMatchObject({
      type: "static_select",
      action_id: "priority",
      selected_option: { value: "high", text: { text: "High" } },
    });

    // By text as well as by value; a multi-select adds to what's chosen.
    await ui.select("labels", ["bug", "Docs"]);
    expect(ui.lastAction).toMatchObject({
      action_id: "labels",
      selected_options: [{ value: "bug" }, { value: "docs" }],
    });
    await ui.deselect("labels", "bug");
    expect(ui.lastAction).toMatchObject({ selected_options: [{ value: "docs" }] });

    await ui.select("more", "archive");
    expect(ui.lastAction).toMatchObject({
      type: "overflow",
      selected_option: { value: "archive" },
    });

    await ui.select("size", "l");
    expect(ui.lastAction).toMatchObject({ type: "radio_buttons", selected_option: { value: "l" } });

    await ui.select("notify", ["email", "sms"]);
    await ui.deselect("notify", "email");
    expect(ui.lastAction).toMatchObject({
      type: "checkboxes",
      selected_options: [{ value: "sms" }],
    });
    expect(ui.state.choices?.notify).toMatchObject({ selected_options: [{ value: "sms" }] });
  });

  it("picks from a static select without a search field", async () => {
    const ui = renderBlocks([
      {
        type: "actions",
        block_id: "controls",
        elements: [
          {
            type: "static_select",
            action_id: "stage",
            show_search_input: false,
            options: [option("Planning", "planning"), option("Released", "released")],
          },
        ],
      },
    ]);
    await ui.select("stage", "released");
    expect(ui.lastAction).toMatchObject({ selected_option: { value: "released" } });
  });

  it("names the options a select shows when the value isn't one", async () => {
    const ui = renderBlocks([
      {
        type: "actions",
        elements: [
          {
            type: "static_select",
            action_id: "priority",
            options: [option("Low", "low"), option("High", "high")],
          },
        ],
      },
    ]);
    await expect(ui.select("priority", "urgent")).rejects.toThrow(
      /No option "urgent" .* Its list shows "Low", "High"/,
    );
  });

  it("accepts the dialog of a checkbox it unchecks, or denies it", async () => {
    const ui = renderBlocks([
      {
        type: "actions",
        elements: [
          {
            type: "checkboxes",
            action_id: "notify",
            options: [{ text: text("Email"), value: "email" }],
            initial_options: [{ text: text("Email"), value: "email" }],
            confirm: { title: text("Sure?"), text: text("Stops the mails."), confirm: text("Yes") },
          },
        ],
      },
    ]);
    expect(await ui.deselect("notify", "email", { confirm: false })).toEqual([]);
    expect(await ui.deselect("notify", "email")).toMatchObject([
      { actions: [{ action_id: "notify", selected_options: [] }] },
    ]);
  });

  it("accepts the dialog of a multi-select's chip it removes, or denies it", async () => {
    const ui = renderBlocks([
      {
        type: "input",
        dispatch_action: true,
        label: text("Fruit"),
        element: {
          type: "multi_static_select",
          action_id: "fruit",
          options: [option("Apple", "apple"), option("Pear", "pear")],
          initial_options: [option("Apple", "apple"), option("Pear", "pear")],
          confirm: { title: text("Sure?"), text: text("Takes it out."), confirm: text("Yes") },
        },
      },
    ]);
    expect(await ui.deselect("fruit", "apple", { confirm: false })).toEqual([]);
    expect(await ui.deselect("fruit", ["apple", "pear"])).toMatchObject([
      { actions: [{ selected_options: [{ value: "pear" }] }] },
      { actions: [{ selected_options: [] }] },
    ]);
  });

  it("accepts the question in a multi-select's selection dialog, or denies it", async () => {
    const ui = renderBlocks([
      {
        type: "section",
        text: text("Pick fruit"),
        accessory: {
          type: "multi_static_select",
          action_id: "fruit",
          options: [option("Apple", "apple"), option("Pear", "pear")],
          confirm: { title: text("Sure?"), text: text("Orders it."), confirm: text("Yes") },
        },
      },
    ]);
    expect(await ui.select("fruit", "apple", { confirm: false })).toEqual([]);
    // Denied, the dialog is gone and so is the pick.
    expect(document.querySelector(".sbk-select-dialog")).toBeNull();
    expect(await ui.select("fruit", "pear")).toMatchObject([
      { actions: [{ selected_options: [{ value: "pear" }] }] },
    ]);
  });

  it("confirms a multi-select's selection dialog as a section accessory", async () => {
    const ui = renderBlocks([
      {
        type: "section",
        block_id: "pick",
        text: { type: "mrkdwn", text: "Pick fruit" },
        accessory: {
          type: "multi_static_select",
          action_id: "fruit",
          placeholder: text("Fruit"),
          options: [option("Apple", "apple"), option("Pear", "pear")],
        },
      },
    ]);
    const sent = await ui.select("fruit", ["apple", "pear"]);
    expect(sent).toHaveLength(1);
    expect(ui.lastAction).toMatchObject({
      action_id: "fruit",
      selected_options: [{ value: "apple" }, { value: "pear" }],
    });
  });

  it("picks a user from the directory, or by ID without one", async () => {
    const blocks: AnyBlock[] = [
      {
        type: "actions",
        block_id: "assign",
        elements: [{ type: "users_select", action_id: "assignee", placeholder: text("Assignee") }],
      },
    ];
    const withDirectory = renderBlocks(blocks, {
      resolvers: {
        directory: () => [
          { type: "user", id: "U0000000001", name: "Ada Lovelace" },
          { type: "user", id: "U0000000002", name: "Grace Hopper" },
        ],
      },
    });
    await withDirectory.select("assignee", "U0000000002");
    expect(withDirectory.lastAction).toMatchObject({ selected_user: "U0000000002" });
    // A name the directory doesn't list isn't an ID, so the select wouldn't take it.
    await expect(withDirectory.select("assignee", "Alan Turing")).rejects.toThrow(
      'No option "Alan Turing" in users_select "assignee". Its list shows "Ada Lovelace", "Grace Hopper". An ID the directory doesn\'t list has to look like Slack\'s, such as "U0123456789".',
    );
    withDirectory.unmount();

    const bare = renderBlocks(blocks);
    await bare.select("assignee", "U0000000003");
    expect(bare.lastAction).toMatchObject({ selected_user: "U0000000003" });
  });

  it("asks the app for an external select's options and records block_suggestion", async () => {
    const ui = renderBlocks(
      [
        {
          type: "actions",
          block_id: "search",
          elements: [
            {
              type: "external_select",
              action_id: "ticket",
              placeholder: text("Ticket"),
              min_query_length: 2,
            },
          ],
        },
      ],
      {
        identity: {
          user: { id: "U0123456789", username: "ada" },
          team: { id: "T0123456789", domain: "example" },
        },
        onOptions: (payload) => ({
          options: [option(`Ticket matching ${payload.value}`, "T-1"), option("Other", "T-2")],
        }),
      },
    );
    await ui.select("ticket", "T-1", { query: "printer" });
    expect(ui.payloads.map((p) => p.type)).toContain("block_suggestion");
    expect(ui.payloads.find((p) => p.type === "block_suggestion")).toMatchObject({
      action_id: "ticket",
      value: "printer",
      user: { id: "U0123456789" },
      team: { id: "T0123456789", domain: "example" },
    });
    expect(ui.lastAction).toMatchObject({
      type: "external_select",
      selected_option: { value: "T-1", text: { text: "Ticket matching printer" } },
    });
  });

  it("asks for a query as long as an external select's min_query_length", async () => {
    const ui = renderBlocks(
      [{ type: "actions", elements: [{ type: "external_select", action_id: "ticket" }] }],
      { onOptions: () => ({ options: [option("T-1", "t1")] }) },
    );
    await expect(ui.select("ticket", "t1")).rejects.toThrow(
      "asks the app for options once 3 characters are typed: pass { query } of at least 3 characters",
    );
    expect(ui.payloads).toEqual([]);
    await ui.select("ticket", "t1", { query: "tic" });
    expect(ui.lastAction).toMatchObject({ selected_option: { value: "t1" } });
  });

  it("follows a message the handler replaces, so its new buttons can be pressed", async () => {
    const ui = renderBlocks(approval, {
      onAction: (action, { message }) => {
        if (action.action_id === "approve") {
          message?.update({
            blocks: [
              {
                type: "actions",
                block_id: "after",
                elements: [{ type: "button", action_id: "undo", text: text("Undo") }],
              },
            ],
          });
        }
      },
    });
    await ui.click("approve");
    expect(ui.getText()).toBe("Undo");
    await ui.click("undo");
    expect(ui.lastAction).toMatchObject({ action_id: "undo", block_id: "after" });
  });

  it("presses an actions block's + N more button to reach a hidden element", async () => {
    const ui = renderBlocks([
      {
        type: "actions",
        elements: Array.from({ length: 7 }, (_, i) => ({
          type: "button" as const,
          action_id: `b${i}`,
          text: text(`Button ${i}`),
        })),
      },
    ]);
    expect(ui.findElement("b6")).toBeNull();
    await ui.click("b6");
    expect(ui.lastAction).toMatchObject({ action_id: "b6" });
  });

  it("presses the sixth element, not the + N more button in its place", async () => {
    const ui = renderBlocks([
      {
        type: "actions",
        elements: Array.from({ length: 7 }, (_, i) => ({
          type: "button" as const,
          action_id: `b${i}`,
          text: text(`Button ${i}`),
        })),
      },
    ]);
    expect(ui.findElement("b5")).toBeNull();
    expect(ui.findElement("b4")?.textContent).toBe("Button 4");
    await ui.click("b5");
    expect(ui.lastAction).toMatchObject({ action_id: "b5" });
    expect(ui.getText("b5")).toBe("Button 5");
  });

  it("opens the collapsed containers around an element, as a user would", async () => {
    const ui = renderBlocks([
      collapsed("outer", collapsed("inner", goButton("Go"))),
    ] as unknown as AnyBlock[]);
    expect(ui.findElement("go")).toBeNull();
    await ui.click("go");
    expect(ui.actions).toMatchObject([{ action_id: "go", block_id: "inner-0" }]);
    expect(ui.getText("go")).toBe("Go");
  });

  it("finds the branch a condition block renders in a collapsed container", async () => {
    const ui = renderBlocks([
      collapsed("details", {
        type: "condition",
        cases: [
          {
            conditions: [{ type: "client", op: "=", value: "mobile" }],
            blocks: [goButton("Mobile")],
          },
        ],
        default: [goButton("Default")],
      }),
    ] as unknown as AnyBlock[]);
    await ui.click("go");
    expect(ui.lastAction?.text).toMatchObject({ text: "Default" });
  });

  it("finds the element in the branch a condition block renders", async () => {
    const ui = renderBlocks([
      {
        type: "condition",
        block_id: "cond",
        cases: [
          {
            conditions: [{ type: "client", op: "=", value: "mobile" }],
            blocks: [goButton("Mobile")],
          },
          {
            conditions: [{ type: "client", op: "=", value: "desktop" }],
            blocks: [{ type: "divider" }, goButton("Desktop")],
          },
        ],
        default: [goButton("Default")],
      } as unknown as AnyBlock,
    ]);
    await ui.click("go");
    // Numbered from 0 within the branch that renders, as the renderer does.
    expect(ui.lastAction).toMatchObject({ action_id: "go", block_id: "cond-1" });
    expect(ui.lastAction?.text).toMatchObject({ text: "Desktop" });
  });

  describe("buttons in a data table", () => {
    const row = (name: string) => [
      { type: "raw_text", text: name },
      {
        type: "action_cell",
        element: {
          type: "button",
          action_id: `open_${name}`,
          text: text(`Open ${name}`),
          value: name,
        },
      },
    ];
    /** Two pages of rows: "a" to "e", and "f" and "g". */
    const table = {
      type: "data_table",
      block_id: "requests",
      rows: [row("header"), ...["a", "b", "c", "d", "e", "f", "g"].map(row)],
    };

    it.each([
      ["its action_id", "open_b"],
      ["its label", "Open b"],
      ["its action_id and block_id", { actionId: "open_b", blockId: "requests" }],
    ])("presses one named by %s", async (_, target) => {
      const ui = renderBlocks([table] as unknown as AnyBlock[]);
      await ui.click(target);
      expect(ui.lastAction).toMatchObject({
        type: "button",
        action_id: "open_b",
        block_id: "requests",
        value: "b",
      });
    });

    it("turns to the page a button is on, forward and back", async () => {
      const ui = renderBlocks([table] as unknown as AnyBlock[]);
      await ui.click("open_g");
      expect(ui.lastAction).toMatchObject({ value: "g" });
      await ui.click("open_a");
      expect(ui.lastAction).toMatchObject({ value: "a" });
    });

    it("tells rows with the same button apart after the table is sorted", async () => {
      const same = (name: string, id: string) => [
        { type: "raw_text", text: name },
        {
          type: "action_cell",
          element: { type: "button", action_id: id, text: text("Open"), value: name },
        },
      ];
      const rows = [row("header"), same("Zoe", "open_1"), same("Ada", "open_2")];
      const ui = renderBlocks([{ ...table, rows }] as unknown as AnyBlock[]);
      const { container } = ui;
      await press(container.querySelector('[role="columnheader"] button')!);
      const items = [...document.querySelectorAll('[role^="menuitem"]')];
      await press(items.find((item) => item.textContent?.includes("Ascending"))!);
      expect(container.querySelector('[role="row"][aria-rowindex="2"]')?.textContent).toContain(
        "Ada",
      );
      await ui.click("open_1");
      expect(ui.lastAction).toMatchObject({ value: "Zoe" });
    });

    it("doesn't find the header's button, which shows as text", async () => {
      const ui = renderBlocks([table] as unknown as AnyBlock[]);
      await expect(ui.click("open_header")).rejects.toThrow('No element matches "open_header"');
    });
  });

  it("presses a button on a carousel's card", async () => {
    const ui = renderBlocks([
      {
        type: "carousel",
        block_id: "deck",
        elements: [openCard("first", "One"), openCard("second", "Two")],
      } as unknown as AnyBlock,
    ]);
    await ui.click("second_open");
    expect(ui.lastAction).toMatchObject({ action_id: "second_open", block_id: "second" });
    expect(ui.getText({ blockId: "second" })).toContain("Two");
  });

  it("finds and reads text with emoji typed in it, which render as images", async () => {
    const card = { ...openCard("first", "✅ Ready :tada:"), actions: [] as unknown[] };
    card.actions = [{ type: "button", action_id: "go", text: text("🎉 Celebrate") }];
    const ui = renderBlocks([card as unknown as AnyBlock]);
    expect(ui.getText({ blockId: "first" })).toContain("✅ Ready :tada:");
    await ui.click("🎉 Celebrate");
    expect(ui.lastAction).toMatchObject({ action_id: "go", text: { text: "🎉 Celebrate" } });
  });

  it("reaches elements in nested blocks", async () => {
    const ui = renderBlocks([
      {
        type: "container",
        block_id: "outer",
        child_blocks: [
          {
            type: "actions",
            block_id: "inner",
            elements: [{ type: "button", action_id: "deep", text: text("Deep") }],
          },
        ],
      } as unknown as AnyBlock,
    ]);
    await ui.click("deep");
    expect(ui.lastAction).toMatchObject({ action_id: "deep", block_id: "inner" });
  });

  it("reads a line break and a blank line in plain text as a space", () => {
    const ui = renderBlocks([
      { type: "header", text: { type: "plain_text", text: "One\nTwo\n\nThree" } },
    ]);
    expect(ui.getText()).toBe("One Two Three");
  });

  it("reads the text on the surface, a block or an element", () => {
    const ui = renderBlocks(approval);
    expect(ui.getText()).toBe("Deploy to production?\nApprove Deny");
    expect(ui.getText({ blockId: "intro" })).toBe("Deploy to production?");
    expect(ui.getText("intro")).toBe("Deploy to production?");
    expect(ui.getText("deny")).toBe("Deny");
    expect(ui.getElement("approve").querySelector("button")?.textContent).toBe("Approve");
  });

  it("rejects with what a handler threw", async () => {
    const ui = renderBlocks(approval, {
      onPayload: async () => {
        throw new Error("app is down");
      },
    });
    await expect(ui.click("approve")).rejects.toThrow("app is down");
  });

  it("unmounts and removes its container", () => {
    const ui = renderBlocks(approval);
    const { container } = ui;
    ui.unmount();
    expect(container.isConnected).toBe(false);
  });
});

const ticketModal: ViewLike = {
  type: "modal",
  callback_id: "new_ticket",
  private_metadata: "channel=C0123456789",
  title: text("New ticket"),
  submit: text("Create"),
  close: text("Cancel"),
  blocks: [
    {
      type: "input",
      block_id: "title_block",
      label: text("Title"),
      element: { type: "plain_text_input", action_id: "title" },
    },
    {
      type: "input",
      block_id: "priority_block",
      label: text("Priority"),
      element: {
        type: "static_select",
        action_id: "priority",
        options: [option("Low", "low"), option("High", "high")],
      },
    },
    {
      type: "input",
      block_id: "due_block",
      label: text("Due"),
      optional: true,
      element: { type: "datepicker", action_id: "due" },
    },
    {
      type: "input",
      block_id: "time_block",
      label: text("At"),
      optional: true,
      element: { type: "timepicker", action_id: "at" },
    },
  ],
};

describe("renderView", () => {
  it("fills a modal by label and action_id, and returns the view_submission payload", async () => {
    const ui = renderView(ticketModal);
    await ui.type("Title", "Printer on fire");
    await ui.select("priority", "high");
    await ui.pickDate("due", "2026-12-24");
    await ui.pickTime("at", "15:30");

    // Input blocks don't dispatch actions without dispatch_action.
    expect(ui.actions).toEqual([]);

    const payload = await ui.submit();
    expect(payload).toMatchObject({
      type: "view_submission",
      view: {
        callback_id: "new_ticket",
        private_metadata: "channel=C0123456789",
        state: {
          values: {
            title_block: { title: { type: "plain_text_input", value: "Printer on fire" } },
            priority_block: {
              priority: { type: "static_select", selected_option: { value: "high" } },
            },
            due_block: { due: { type: "datepicker", selected_date: "2026-12-24" } },
            time_block: { at: { type: "timepicker", selected_time: "15:30" } },
          },
        },
      },
    });
    expect(ui.lastPayload).toBe(payload);
  });

  it("rejects with Slack's own errors when a required input is empty", async () => {
    const ui = renderView(ticketModal);
    const error = await ui.submit().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SubmitBlockedError);
    expect((error as SubmitBlockedError).errors).toEqual({
      title_block: expect.any(String),
      priority_block: expect.any(String),
    });
    expect(ui.payloads).toEqual([]);
    expect(Object.keys(ui.errors)).toEqual(["title_block", "priority_block"]);
  });

  it("says that an earlier submission is pending when it's submitted twice at once", async () => {
    const ui = renderView(ticketModal, {
      onSubmit: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return { response_action: "errors", errors: { title_block: "Already filed" } };
      },
    });
    await ui.type("title", "Printer on fire");
    await ui.select("priority", "high");

    const [first, second] = await Promise.allSettled([ui.submit(), ui.submit()]);
    expect(first.status).toBe("fulfilled");
    const { reason } = second as PromiseRejectedResult;
    expect(reason).toBeInstanceOf(SubmitBlockedError);
    expect(reason.message).toBe(
      "The modal wasn't submitted: an earlier submission is still pending.",
    );
    expect(reason.errors).toEqual({});
    expect(ui.payloads.filter((p) => p.type === "view_submission")).toHaveLength(1);
  });

  it("shows the errors the app answers with", async () => {
    const ui = renderView(ticketModal, {
      onSubmit: () => ({ response_action: "errors", errors: { title_block: "Already filed" } }),
    });
    await ui.type("title", "Duplicate");
    await ui.select("priority", "low");
    await ui.submit();
    expect(ui.errors).toEqual({ title_block: "Already filed" });
  });

  it("follows a pushed modal, so its elements can be used and submitted", async () => {
    const confirmView: ViewLike = {
      type: "modal",
      callback_id: "confirm",
      title: text("Confirm"),
      submit: text("Yes"),
      blocks: [
        {
          type: "actions",
          block_id: "extra",
          elements: [{ type: "button", action_id: "notify", text: text("Notify team") }],
        },
      ],
    };
    const ui = renderView(ticketModal, {
      onSubmit: (payload) =>
        payload.view.callback_id === "new_ticket"
          ? { response_action: "push", view: confirmView }
          : undefined,
    });
    await ui.type("title", "Printer on fire");
    await ui.select("priority", "high");
    await ui.submit();

    expect(ui.view?.callback_id).toBe("confirm");
    expect(ui.getText()).toBe("Notify team");
    await ui.click("notify");
    expect(ui.lastPayload).toMatchObject({
      type: "block_actions",
      view: { callback_id: "confirm" },
      container: { type: "view" },
    });
    const second = await ui.submit();
    expect(second.view.callback_id).toBe("confirm");
    expect(ui.view?.callback_id).toBe("new_ticket");
  });

  it("follows modals the handlers open with views.open", async () => {
    const ui = renderBlocks(
      [
        {
          type: "actions",
          elements: [{ type: "button", action_id: "open", text: text("Open") }],
        },
      ],
      { onAction: (_, { views }) => void views.open(ticketModal) },
    );
    await ui.click("open");
    expect(ui.view?.callback_id).toBe("new_ticket");
    await ui.type("title", "From a message");
    await ui.select("priority", "low");
    const payload = await ui.submit();
    expect(payload.view.state.values.title_block?.title).toMatchObject({ value: "From a message" });
    expect(ui.view).toBeUndefined();
  });

  it("sends an input's action on Enter or as typing pauses when it dispatches", async () => {
    const ui = renderView({
      type: "modal",
      title: text("Search"),
      blocks: [
        {
          type: "input",
          block_id: "on_enter",
          dispatch_action: true,
          label: text("Query"),
          element: { type: "plain_text_input", action_id: "query" },
        },
        {
          type: "input",
          block_id: "live",
          dispatch_action: true,
          label: text("Live"),
          element: {
            type: "plain_text_input",
            action_id: "live_query",
            dispatch_action_config: { trigger_actions_on: ["on_character_entered"] },
          },
        },
      ],
    });
    expect(await ui.type("query", "cats")).toEqual([]);
    await ui.type("query", "cats", { enter: true });
    expect(ui.lastAction).toMatchObject({ action_id: "query", value: "cats" });

    await ui.type("live_query", "dogs");
    expect(ui.lastAction).toMatchObject({ action_id: "live_query", value: "dogs" });
  });

  it("goes back from a pushed modal with its footer's close button", async () => {
    const next: ViewLike = {
      type: "modal",
      callback_id: "step_two",
      title: text("Step two"),
      close: text("Back"),
      notify_on_close: true,
      blocks: [{ type: "section", text: text("Second step") }],
    };
    const ui = renderBlocks(
      [
        {
          type: "actions",
          elements: [{ type: "button", action_id: "start", text: text("Start") }],
        },
      ],
      {
        onAction: (_, { views }) => {
          views.open(ticketModal);
          views.push(next);
        },
      },
    );
    await ui.click("start");
    expect(ui.view?.callback_id).toBe("step_two");
    const closed = await ui.back();
    expect(closed).toMatchObject({ type: "view_closed", view: { callback_id: "step_two" } });
    expect(ui.view?.callback_id).toBe("new_ticket");
    await ui.type("title", "Still here");
    // The ticket modal sends no view_closed: it didn't ask for notify_on_close.
    expect(await ui.back()).toBeUndefined();
    expect(ui.view).toBeUndefined();
    await expect(ui.back()).rejects.toThrow("Pressing the footer's close needs a modal on top.");
  });

  it("returns the view_closed payload when the modal is closed", async () => {
    const ui = renderView(ticketModal);
    await ui.type("title", "Never mind");
    const closed = await ui.close();
    expect(closed).toMatchObject({
      type: "view_closed",
      view: {
        callback_id: "new_ticket",
        state: { values: { title_block: { title: { value: "Never mind" } } } },
      },
    });
  });

  it("renders a Home tab and follows views.publish", async () => {
    const ui = renderView(
      {
        type: "home",
        blocks: [
          {
            type: "actions",
            elements: [{ type: "button", action_id: "refresh", text: text("Refresh") }],
          },
        ],
      },
      {
        onAction: (_, { views }) =>
          views.publish({ type: "home", blocks: [{ type: "section", text: text("Refreshed") }] }),
      },
    );
    await ui.click("refresh");
    expect(ui.lastPayload).toMatchObject({ view: { type: "home" } });
    expect(ui.getText()).toBe("Refreshed");
  });

  describe("a collapsed container", () => {
    const name = {
      type: "input",
      block_id: "name_block",
      label: text("Name"),
      element: { type: "plain_text_input", action_id: "name" },
    };
    const views = [
      ["a modal", "modal"],
      ["the Home tab", "home"],
    ] as const;
    const viewOf = (type: "modal" | "home", ...blocks: object[]) =>
      ({
        type,
        ...(type === "modal" ? { title: text("Ticket"), submit: text("Save") } : {}),
        blocks,
      }) as unknown as ViewLike;

    it.each(views)("in %s hides what's in it from the queries", (_, type) => {
      const ui = renderView(viewOf(type, collapsed("details", name, goButton("Go"))));
      expect(ui.findElement("go")).toBeNull();
      expect(ui.findElement("name")).toBeNull();
      expect(ui.findElement({ blockId: "name_block" })).toBeNull();
      expect(ui.findElement({ blockId: "details" })).not.toBeNull();
      expect(() => ui.getElement("go")).toThrow(`"go" isn't rendered: its block isn't.`);
    });

    it.each(views)("in %s opens before its button is pressed", async (_, type) => {
      const ui = renderView(viewOf(type, collapsed("details", name, goButton("Go"))));
      await ui.click("go");
      expect(ui.lastAction).toMatchObject({ action_id: "go", block_id: "details-1" });
      // Only what's in sight is in the surface's text.
      expect(ui.getText()).toBe("details Name Go");
    });

    it.each(views)("in %s opens before its field is filled in", async (_, type) => {
      const ui = renderView(viewOf(type, collapsed("outer", collapsed("inner", name))));
      await ui.type("Name", "Ada Lovelace");
      expect(ui.getText()).toBe("outer inner Name Ada Lovelace");
    });

    it("comes after an element in sight with the same action_id", async () => {
      const ui = renderView(
        viewOf("modal", collapsed("details", name, goButton("Hidden")), goButton("Shown")),
      );
      await ui.click("go");
      expect(ui.lastAction?.text).toMatchObject({ text: "Shown" });
      expect(ui.getText()).toBe("details\nShown");
    });

    it("keeps an error in it out of `errors` once it's closed again", async () => {
      const ui = renderView(viewOf("modal", collapsed("details", name)));
      await expect(ui.submit()).rejects.toBeInstanceOf(SubmitBlockedError);
      expect(ui.errors).toEqual({ name_block: "Please complete this required field." });
      await press(ui.getElement({ blockId: "details" }).querySelector("button")!);
      expect(ui.errors).toEqual({});
    });
  });
});

/** A Bolt app that authorizes every request without calling Slack. */
function boltApp(): App {
  return new App({
    signingSecret: "test-signing-secret",
    logLevel: LogLevel.ERROR,
    authorize: async () => ({
      botToken: "xoxb-test",
      botId: "B00000000",
      botUserId: "U00000000",
    }),
  });
}

describe("openTable", () => {
  const raw = (value: string) => ({ type: "raw_text", text: value });
  const table = (block_id: string, count: number) => ({
    type: "table",
    block_id,
    rows: Array.from({ length: count }, (_, i) => [raw(`${block_id} ${i}`)]),
  });
  const long = (...blocks: object[]) => renderBlocks(blocks as unknown as AnyBlock[]);

  it("opens the only long table and resolves with the dialog that has every row", async () => {
    const ui = long(table("short", 10), table("tasks", 12));
    expect(ui.getText()).not.toContain("tasks 11");
    const dialog = await ui.openTable();
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.querySelectorAll("tr")).toHaveLength(12);
    expect(dialog.textContent).toContain("tasks 11");
  });

  it("opens the table of the block it's given, and closes the one that was open", async () => {
    const ui = long(table("tasks", 12), table("people", 11));
    await ui.openTable("tasks");
    const dialog = await ui.openTable("people");
    expect(dialog.textContent).toContain("people 10");
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  });

  it("opens the container around the table first", async () => {
    const container = {
      type: "container",
      title: text("Report"),
      is_collapsible: true,
      default_collapsed: true,
      child_blocks: [table("tasks", 12)],
    };
    const ui = long(container);
    await expect(ui.openTable()).rejects.toThrow("Name one in a collapsed container");
    const dialog = await ui.openTable("tasks");
    expect(dialog.querySelectorAll("tr")).toHaveLength(12);
  });

  it("opens a long table in a markdown block", async () => {
    const rows = Array.from({ length: 11 }, (_, i) => `| Row ${i} |`).join("\n");
    const ui = long({ type: "markdown", block_id: "md", text: `| Name |\n|---|\n${rows}` });
    expect((await ui.openTable("md")).textContent).toContain("Row 10");
  });

  it("says so when there's no long table, or more than one", async () => {
    await expect(long(table("tasks", 10)).openTable()).rejects.toThrow(
      "No table of more than ten rows on this surface",
    );
    await expect(long(table("tasks", 10)).openTable("tasks")).rejects.toThrow(
      'No table of more than ten rows in "tasks"',
    );
    await expect(long(table("a", 11), table("b", 11)).openTable()).rejects.toThrow(
      "2 tables of more than ten rows on this surface",
    );
  });
});

describe("a name", () => {
  // Slack draws one line break as a new line, leaves a gap for more, and drops the ones at the edges.
  const written = "\nFast\n\n\nlane\n";
  const drawn = "Fast lane";
  const lanes = [option("Slow lane", "slow"), option(written, "fast")];
  const element = (type: string, more: object = {}) =>
    [
      { type: "actions", elements: [{ type, action_id: "lane", options: lanes, ...more }] },
    ] as unknown as AnyBlock[];
  /** The value of the option in the last action, or the values of all of them. */
  const picked = (action: unknown) => {
    const { selected_option, selected_options } = action as {
      selected_option?: { value: string };
      selected_options?: { value: string }[];
    };
    return selected_option?.value ?? selected_options?.map((o) => o.value).join();
  };
  const names = [
    ["its value", "fast"],
    ["its text in the payload", written],
    ["its text as drawn", drawn],
  ];

  describe.each([
    "static_select",
    "multi_static_select",
    "overflow",
    "radio_buttons",
    "checkboxes",
  ])("in %s", (type) => {
    it.each(names)("picks an option with line breaks by %s", async (_, name) => {
      const ui = renderBlocks(element(type));
      await ui.select("lane", name);
      expect(picked(ui.lastAction)).toBe("fast");
    });

    it("tells options that are drawn alike apart by their value and their text", async () => {
      const options = [option("Fast lane", "one"), option("Fast\nlane", "two")];
      for (const [name, value] of [
        ["one", "one"],
        ["two", "two"],
        ["Fast lane", "one"],
        ["Fast\nlane", "two"],
      ]) {
        const ui = renderBlocks(element(type, { options }));
        await ui.select("lane", name!);
        expect(picked(ui.lastAction)).toBe(value);
        ui.unmount();
      }
    });

    it("throws for text that two options are drawn with", async () => {
      const options = [option("Fast\nlane", "one"), option("Fast  lane", "two")];
      const ui = renderBlocks(element(type, { options }));
      await expect(ui.select("lane", "Fast lane")).rejects.toThrow(
        /2 options read "Fast lane".*"one", "two"/,
      );
      expect(ui.actions).toHaveLength(0);
    });
  });

  it.each(["static_select", "overflow"])(
    "picks the option itself in %s, not an earlier one that starts with its text",
    async (type) => {
      const options = [
        option("Fast lane", "long"),
        { ...option("Fast", "short"), description: text("Today") },
      ];
      const ui = renderBlocks(element(type, { options }));
      await ui.select("lane", "short");
      expect(picked(ui.lastAction)).toBe("short");
    },
  );

  it("doesn't take the start of an option's text for its name", async () => {
    const ui = renderBlocks(element("static_select"));
    await expect(ui.select("lane", "Slow")).rejects.toThrow(
      /No option "Slow".*Its list shows "Slow lane", "Fast lane"/,
    );
  });

  it.each(["radio_buttons", "checkboxes"])(
    "takes the text of %s with or without its formatting marks",
    async (type) => {
      const options = [
        { text: { type: "mrkdwn", text: "*Fast* &amp; `safe`" }, value: "fast" },
        option("Slow", "slow"),
      ];
      for (const name of ["*Fast* &amp; `safe`", "Fast & safe"]) {
        const ui = renderBlocks(element(type, { options }));
        await ui.select("lane", name);
        expect(picked(ui.lastAction)).toBe("fast");
        ui.unmount();
      }
    },
  );

  describe.each([
    ["a field", (el: object) => ({ type: "actions", elements: [el] })],
    [
      "a selection dialog",
      (accessory: object) => ({ type: "section", text: text("Lanes"), accessory }),
    ],
  ])("of a chip in %s", (_, block) => {
    it.each(names)("deselects an option with line breaks by %s", async (_, name) => {
      const lane = {
        type: "multi_static_select",
        action_id: "lane",
        options: lanes,
        initial_options: lanes,
      };
      const ui = renderBlocks([block(lane) as unknown as AnyBlock]);
      await ui.deselect("lane", name);
      expect(picked(ui.lastAction)).toBe("slow");
    });
  });

  it("deselects an option the app hasn't listed by its text as drawn", async () => {
    const more = { options: undefined, initial_options: lanes };
    const ui = renderBlocks(element("multi_external_select", more));
    await ui.deselect("lane", drawn);
    expect(picked(ui.lastAction)).toBe("slow");
  });

  it("asks the app for an external select's options with every space of the name", async () => {
    const options = [option("Fast lane", "id one"), option("Fast  lane", "id  two")];
    // As an app that filters its options does.
    const onOptions = ({ value }: { value: string }) => ({
      options: options.filter((o) => o.value === value || o.text.text === value),
    });
    for (const name of ["id  two", "Fast  lane"]) {
      const ui = renderBlocks(element("external_select", { options: undefined }), { onOptions });
      await ui.select("lane", name);
      expect(picked(ui.lastAction)).toBe("id  two");
      ui.unmount();
    }
  });

  it("asks the app for an external select's options without line breaks", async () => {
    const onOptions = vi.fn(() => ({ options: lanes }));
    const ui = renderBlocks(element("external_select", { options: undefined }), { onOptions });
    await ui.select("lane", written);
    expect(onOptions).toHaveBeenLastCalledWith(expect.objectContaining({ value: drawn }));
    expect(picked(ui.lastAction)).toBe("fast");
  });

  it.each([
    ["its text in the payload", written],
    ["its text as drawn", drawn],
  ])("presses a feedback button by %s", async (_, name) => {
    const ui = renderBlocks([
      {
        type: "context_actions",
        elements: [
          {
            type: "feedback_buttons",
            action_id: "rating",
            positive_button: { text: text("Good"), value: "good" },
            negative_button: { text: text(written), value: "bad" },
          },
        ],
      } as unknown as AnyBlock,
    ]);
    await ui.select("rating", name);
    expect(ui.lastAction).toMatchObject({ value: "bad" });
  });

  const long = "Send the release notes to everyone in the workspace";
  const cut = "Send the release notes to everyone in th…";

  it.each([
    ["with line breaks, by its text in the payload", written, written],
    ["with line breaks, by its text as drawn", written, drawn],
    ["with a long label, by its text in the payload", long, long],
    ["with a long label, by its text as drawn", long, cut],
  ])("presses a button %s", async (_, label, name) => {
    const button = { type: "button", action_id: "go", text: text(label) };
    for (const block of [
      { type: "actions", elements: [button] },
      { type: "section", text: text("Release"), accessory: button },
      { type: "card", body: text("Release"), actions: [button] },
    ]) {
      const ui = renderBlocks([block as unknown as AnyBlock]);
      await ui.click(name);
      await ui.click({ label: name });
      expect(ui.actions.map((a) => a.action_id)).toEqual(["go", "go"]);
      expect(ui.getText(name)).toBe(ui.getText("go"));
      ui.unmount();
    }
  });

  it("reaches a button behind + N more by its text as drawn", async () => {
    const elements = [1, 2, 3, 4, 5, 6].map((n) => ({
      type: "button",
      action_id: `b${n}`,
      text: text(`Step\n${n}`),
    }));
    const ui = renderBlocks([{ type: "actions", elements } as unknown as AnyBlock]);
    await ui.click("Step 6");
    expect(ui.lastAction).toMatchObject({ action_id: "b6" });
  });

  it("presses the card button it names when two are drawn alike", async () => {
    const actions = ["primary", undefined, "danger", undefined].map((style, i) => ({
      type: "button",
      action_id: `b${i}`,
      text: text(`${long} ${i}`),
      style,
    }));
    const ui = renderBlocks([
      { type: "card", body: text("Release"), actions } as unknown as AnyBlock,
    ]);
    for (const { action_id } of actions) {
      await ui.click(action_id);
      expect(ui.lastAction).toMatchObject({ action_id });
    }
    await expect(ui.click(cut)).rejects.toThrow(/4 elements match/);
  });

  it("prefers the button whose text in the payload it is, and throws when none is", async () => {
    const buttons = (...labels: string[]) => [
      {
        type: "actions",
        elements: labels.map((label, i) => ({
          type: "button",
          action_id: `b${i}`,
          text: text(label),
        })),
      } as unknown as AnyBlock,
    ];
    const one = renderBlocks(buttons("Fast\nlane", "Fast lane"));
    for (const target of ["Fast lane", { label: "Fast lane" }]) {
      await one.click(target);
      expect(one.lastAction).toMatchObject({ action_id: "b1" });
    }
    const none = renderBlocks(buttons("Fast\nlane", "Fast  lane"));
    await expect(none.click("Fast lane")).rejects.toThrow(/2 elements match "Fast lane"/);
  });

  it("still means a block when it's a block_id, whatever is drawn elsewhere", () => {
    const ui = renderBlocks([
      { type: "section", block_id: "Fast lane", text: text("The block") },
      ...element("overflow"),
      goButton("Fast\nlane") as unknown as AnyBlock,
    ]);
    expect(ui.getText("Fast lane")).toBe("The block");
  });

  it("finds a field by its label and a select by its placeholder, as drawn", async () => {
    const ui = renderView({
      type: "modal",
      title: text("Trip"),
      blocks: [
        {
          type: "input",
          block_id: "name",
          optional: true,
          label: text("Your\nname"),
          element: { type: "plain_text_input", action_id: "name", placeholder: text("Ada 🚀") },
        },
        {
          type: "actions",
          block_id: "more",
          elements: [
            {
              type: "static_select",
              action_id: "lane",
              placeholder: text("Pick 🚀\na lane"),
              options: lanes,
            },
          ],
        },
      ],
    } as unknown as ViewLike);
    await ui.type("Your name", "Ada");
    expect(ui.state.name?.name?.value).toBe("Ada");
    await ui.type("Your name (optional)", "Grace");
    expect(ui.state.name?.name?.value).toBe("Grace");
    // A text field shows an emoji typed in its placeholder as the shortcode.
    await ui.type("Ada :rocket:", "Alan");
    expect(ui.state.name?.name?.value).toBe("Alan");
    await ui.select("Pick 🚀 a lane", "fast");
    expect(ui.state.more?.lane).toMatchObject({ selected_option: { value: "fast" } });
  });
});

describe("Bolt round trip", () => {
  it("runs the app's action listener with the payload", async () => {
    const app = boltApp();
    const seen: string[] = [];
    app.action("approve", async ({ ack, action, body }) => {
      await ack();
      if ("value" in action && action.value) seen.push(`${body.type}:${action.value}`);
    });
    const ui = renderBlocks(approval, boltTransport(app));
    await ui.click("approve");
    expect(seen).toEqual(["block_actions:yes"]);
  });

  it("applies what app.view acks to the modal", async () => {
    const app = boltApp();
    app.view("new_ticket", async ({ ack, view }) => {
      const title = view.state.values.title_block?.title?.value ?? "";
      if (title.length < 5) {
        await ack({ response_action: "errors", errors: { title_block: "Say a bit more" } });
      } else {
        await ack();
      }
    });
    const ui = renderView(ticketModal, boltTransport(app));
    await ui.type("title", "Hi");
    await ui.select("priority", "low");
    await ui.submit();
    expect(ui.errors).toEqual({ title_block: "Say a bit more" });

    await ui.type("title", "Printer on fire");
    await ui.submit();
    expect(ui.errors).toEqual({});
  });

  it("returns what a listener acked", async () => {
    const app = boltApp();
    app.options("ticket", async ({ ack }) => {
      await ack({ options: [option("T-1", "t1")] });
    });
    const acked = await sendToBolt(app, {
      type: "block_suggestion",
      action_id: "ticket",
      block_id: "b",
      value: "t",
      team: { id: "T00000000", domain: "workspace" },
      user: { id: "U00000000" },
      api_app_id: "A00000000",
      token: "verification-token",
      container: { type: "message", message_ts: "1700000000.000100" },
    });
    expect(acked).toEqual({ options: [option("T-1", "t1")] });
  });
});

/** The people and channels the directory selects list. */
const directory = () => [
  { type: "user" as const, id: "U0000000001", name: "Ada Lovelace" },
  { type: "channel" as const, id: "C0000000001", name: "general" },
  { type: "channel" as const, id: "C0000000002", name: "random" },
];

describe("every element the docs list", () => {
  it("presses workflow, icon and card buttons, and feedback buttons", async () => {
    const ui = renderBlocks([
      {
        type: "actions",
        block_id: "run",
        elements: [
          {
            type: "workflow_button",
            action_id: "run_workflow",
            text: text("Run workflow"),
            workflow: { trigger: { url: "https://slack.com/shortcuts/Ft0000000000/abc" } },
          },
        ],
      },
      {
        type: "context_actions",
        block_id: "row",
        elements: [
          {
            type: "feedback_buttons",
            action_id: "feedback",
            positive_button: { text: text("Good"), value: "up" },
            negative_button: { text: text("Bad"), value: "down" },
          },
          { type: "icon_button", action_id: "remove", icon: "trash", text: text("Remove") },
        ],
      },
      {
        type: "card",
        block_id: "card",
        body: { type: "mrkdwn", text: "A card" },
        actions: [
          { type: "button", action_id: "card_ok", style: "primary", text: text("OK") },
          { type: "button", action_id: "card_no", style: "danger", text: text("No") },
        ],
      },
    ] as unknown as AnyBlock[]);

    await ui.click("run_workflow");
    expect(ui.lastAction).toMatchObject({ type: "workflow_button", action_id: "run_workflow" });
    await ui.click("remove");
    expect(ui.lastAction).toMatchObject({ type: "icon_button", block_id: "row" });
    await ui.select("feedback", "down");
    expect(ui.lastAction).toMatchObject({ type: "feedback_buttons", value: "down" });
    await ui.select("feedback", "positive");
    expect(ui.lastAction).toMatchObject({ value: "up" });
    await ui.click("card_no");
    expect(ui.lastAction).toMatchObject({ action_id: "card_no", block_id: "card" });
    await ui.click("card_ok");
    expect(ui.lastAction).toMatchObject({ action_id: "card_ok" });
  });

  it("reaches the blocks of a layout, numbered as they're drawn", async () => {
    const items = (...labels: string[]) => ({
      items: labels.map((label) => ({ block: goButton(label) })),
    });
    const ui = renderBlocks([
      {
        type: "layout",
        block_id: "grid",
        label: "Steps",
        rows: [null, { items: [null, {}, { block: "x" }] }, items("One", "Two"), items("Three")],
        fallback: [goButton("Fallback")],
      },
    ] as unknown as AnyBlock[]);
    await ui.click("Three");
    expect(ui.lastAction).toMatchObject({ action_id: "go", block_id: "grid-2" });
    await ui.click({ blockId: "grid-1", actionId: "go" });
    expect(ui.lastAction).toMatchObject({ text: { text: "Two" } });
    await expect(ui.click("Fallback")).rejects.toThrow("No element matches");
  });

  it("connects and disconnects an auth provider", async () => {
    const provider = (value: string, fields: object) => ({
      type: "auth_provider",
      block_id: value,
      value,
      name: text(value),
      ...fields,
    });
    const ui = renderBlocks([
      provider("tracker", { is_connected: false }),
      provider("calendar", { is_connected: true }),
      provider("mail", {
        is_connected: true,
        accessory: { type: "overflow", action_id: "manage", options: [option("Switch", "switch")] },
      }),
    ] as unknown as AnyBlock[]);
    await ui.click("auth_provider_connect");
    expect(ui.lastAction).toMatchObject({ block_id: "tracker", value: "tracker" });
    await ui.click("auth_provider_disconnect");
    expect(ui.lastAction).toMatchObject({ block_id: "calendar", value: "calendar" });
    await ui.select("manage", "auth_provider_disconnect");
    expect(ui.lastAction).toMatchObject({
      block_id: "mail",
      selected_option: { value: "auth_provider_disconnect" },
    });
  });

  it("picks in conversations, channels and the multi directory selects", async () => {
    const ui = renderBlocks(
      [
        {
          type: "actions",
          block_id: "pick",
          elements: [
            { type: "conversations_select", action_id: "conv", placeholder: text("Conversation") },
            { type: "channels_select", action_id: "chan", placeholder: text("Channel") },
            { type: "multi_users_select", action_id: "people", placeholder: text("People") },
            {
              type: "multi_conversations_select",
              action_id: "convs",
              placeholder: text("Conversations"),
            },
            { type: "multi_channels_select", action_id: "chans", placeholder: text("Channels") },
          ],
        },
      ],
      { resolvers: { directory } },
    );
    await ui.select("conv", "C0000000001");
    expect(ui.lastAction).toMatchObject({ selected_conversation: "C0000000001" });
    await ui.select("chan", "random");
    expect(ui.lastAction).toMatchObject({ selected_channel: "C0000000002" });
    await ui.select("people", ["U0000000001", "U0000000009"]);
    expect(ui.lastAction).toMatchObject({ selected_users: ["U0000000001", "U0000000009"] });
    await ui.deselect("people", "U0000000001");
    expect(ui.lastAction).toMatchObject({ selected_users: ["U0000000009"] });
    await ui.select("convs", ["C0000000001", "C0000000002"]);
    expect(ui.lastAction).toMatchObject({ selected_conversations: ["C0000000001", "C0000000002"] });
    await ui.select("chans", "C0000000002");
    expect(ui.lastAction).toMatchObject({ selected_channels: ["C0000000002"] });
  });

  it("picks in a multi external select from the app's options", async () => {
    const ui = renderBlocks(
      [
        {
          type: "actions",
          elements: [
            { type: "multi_external_select", action_id: "tags", placeholder: text("Tags") },
          ],
        },
      ],
      { onOptions: () => ({ options: [option("Alpha", "a"), option("Beta", "b")] }) },
    );
    await ui.select("tags", ["a", "Beta"], { query: "any" });
    expect(ui.lastAction).toMatchObject({
      type: "multi_external_select",
      selected_options: [{ value: "a" }, { value: "b" }],
    });
  });

  it("deselects in a section accessory's selection dialog", async () => {
    const ui = renderBlocks([
      {
        type: "section",
        text: { type: "mrkdwn", text: "Fruit" },
        accessory: {
          type: "multi_static_select",
          action_id: "fruit",
          options: [option("Apple", "apple"), option("Pear", "pear")],
          initial_options: [option("Apple", "apple"), option("Pear", "pear")],
        },
      },
    ]);
    const sent = await ui.deselect("fruit", "apple");
    expect(sent).toHaveLength(1);
    expect(ui.lastAction).toMatchObject({ selected_options: [{ value: "pear" }] });
  });

  it("fills email, URL, number and datetime inputs", async () => {
    const ui = renderView({
      type: "modal",
      title: text("Profile"),
      submit: text("Save"),
      blocks: [
        {
          type: "input",
          block_id: "email",
          label: text("Email"),
          element: { type: "email_text_input", action_id: "value" },
        },
        {
          type: "input",
          block_id: "site",
          label: text("Website"),
          element: { type: "url_text_input", action_id: "value" },
        },
        {
          type: "input",
          block_id: "age",
          label: text("Age"),
          element: { type: "number_input", action_id: "value", is_decimal_allowed: false },
        },
        {
          type: "input",
          block_id: "when",
          label: text("When"),
          element: { type: "datetimepicker", action_id: "value" },
        },
      ],
    });
    await ui.type("Email", "name@example.com");
    await ui.type("Website", "https://example.com");
    await ui.type("Age", "42");
    await ui.pickDate("When", "2026-12-24");
    await ui.pickTime("When", "09:15");
    const payload = await ui.submit();
    expect(payload.view.state.values).toMatchObject({
      email: { value: { type: "email_text_input", value: "name@example.com" } },
      site: { value: { type: "url_text_input", value: "https://example.com" } },
      age: { value: { type: "number_input", value: "42" } },
      // 2026-12-24 09:15 UTC, the tester's default zone.
      when: { value: { type: "datetimepicker", selected_date_time: 1798103700 } },
    });
  });

  it("names the element types it can't use", async () => {
    const ui = renderView({
      type: "modal",
      title: text("Notes"),
      blocks: [
        {
          type: "input",
          block_id: "notes",
          label: text("Notes"),
          element: { type: "rich_text_input", action_id: "notes" },
        },
      ],
    });
    await expect(ui.type("notes", "hi")).rejects.toThrow(
      /Can't type into the rich_text_input "notes": type into works on plain_text_input/,
    );
  });
});

describe("handler errors", () => {
  it("rejects submit() when onSubmit throws before returning, and keeps the modal open", async () => {
    const ui = renderView(ticketModal, {
      onSubmit: () => {
        throw new Error("no app");
      },
    });
    await ui.type("title", "Printer on fire");
    await ui.select("priority", "low");
    await expect(ui.submit()).rejects.toThrow("no app");
    expect(ui.getText("title")).toBe("Printer on fire");
  });

  it("rejects submit() when onSubmit's promise rejects", async () => {
    const ui = renderView(ticketModal, { onSubmit: async () => Promise.reject(new Error("503")) });
    await ui.type("title", "Printer on fire");
    await ui.select("priority", "low");
    await expect(ui.submit()).rejects.toThrow("503");
  });

  it("rejects close() when onClose throws", async () => {
    const ui = renderView(ticketModal, {
      onClose: () => {
        throw new Error("close failed");
      },
    });
    await expect(ui.close()).rejects.toThrow("close failed");
  });

  it("rejects select() when onOptions throws", async () => {
    const ui = renderBlocks(
      [{ type: "actions", elements: [{ type: "external_select", action_id: "ticket" }] }],
      {
        onOptions: () => {
          throw new Error("search is down");
        },
      },
    );
    await expect(ui.select("ticket", "T-1")).rejects.toThrow("search is down");
  });
});

describe("state, rerender and cleanup", () => {
  it("reports the state of the surface on top", async () => {
    const ui = renderBlocks(
      [
        {
          type: "actions",
          block_id: "row",
          elements: [
            {
              type: "static_select",
              action_id: "team",
              options: [option("Red", "red"), option("Blue", "blue")],
            },
            { type: "button", action_id: "open", text: text("Open") },
          ],
        },
      ],
      {
        onAction: (action, { views }) =>
          void (action.action_id === "open" && views.open(ticketModal)),
      },
    );
    await ui.select("team", "blue");
    await ui.click("open");
    await ui.type("title", "In the modal");
    expect(ui.state.title_block?.title).toMatchObject({ value: "In the modal" });
    await ui.close();
    expect(ui.view).toBeUndefined();
    expect(ui.state).toMatchObject({ row: { team: { selected_option: { value: "blue" } } } });
    expect(ui.state).not.toHaveProperty("title_block");
  });

  it("finds the right input when an update or rerender puts a new block on top", async () => {
    const row = (name: string) => ({
      type: "input" as const,
      label: text(name),
      element: { type: "plain_text_input" as const, action_id: "name" },
    });
    const more = {
      type: "actions" as const,
      block_id: "more",
      elements: [{ type: "button" as const, action_id: "add", text: text("Add") }],
    };
    const ui = renderView(
      { type: "modal", title: text("People"), blocks: [row("First"), more] },
      {
        onPayload: (payload, { views }) => {
          if ("view" in payload && payload.view)
            views.update({
              type: "modal",
              title: text("People"),
              blocks: [row("New"), ...payload.view.blocks],
            });
        },
      },
    );
    const valueOf = (label: string) => {
      const block = (ui.blocks as readonly { block_id?: string; label?: { text: string } }[]).find(
        (b) => b.label?.text === label,
      );
      return ui.state[block?.block_id ?? ""]?.name?.value;
    };
    await ui.type({ label: "First" }, "Ada");
    await ui.click("add");
    await ui.type({ label: "New" }, "Grace");
    expect([valueOf("New"), valueOf("First")]).toEqual(["Grace", "Ada"]);

    const again = renderView({ type: "modal", title: text("People"), blocks: [row("First")] });
    await again.type({ label: "First" }, "Ada");
    again.rerender([row("New"), row("First")]);
    await again.type({ label: "New" }, "Grace");
    expect(Object.values(again.state).map((v) => v.name?.value)).toEqual(["Ada", "Grace"]);
  });

  it("rerenders a view's blocks, keeping the rest of the view", async () => {
    const ui = renderView(ticketModal);
    ui.rerender([{ type: "section", block_id: "only", text: text("Replaced") }]);
    expect(ui.getText()).toBe("Replaced");
    expect(ui.view?.callback_id).toBe("new_ticket");
    const payload = await ui.submit();
    expect(payload.view).toMatchObject({
      callback_id: "new_ticket",
      blocks: [{ block_id: "only" }],
    });
  });

  it("leaves cleanup to the tests when BLOCK_KIT_TESTING_NO_AUTO_CLEANUP is set", async () => {
    const registered: Array<() => void> = [];
    vi.stubGlobal("afterEach", (fn: () => void) => registered.push(fn));
    vi.stubEnv("BLOCK_KIT_TESTING_NO_AUTO_CLEANUP", "1");
    vi.resetModules();
    try {
      await import("./render");
      expect(registered).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it("rerenders with new blocks", async () => {
    const ui = renderBlocks(approval);
    ui.rerender([
      {
        type: "actions",
        block_id: "v2",
        elements: [{ type: "button", action_id: "retry", text: text("Retry") }],
      },
    ]);
    expect(ui.getText()).toBe("Retry");
    await ui.click("retry");
    expect(ui.lastAction).toMatchObject({ action_id: "retry", block_id: "v2" });
  });

  it("cleanup() unmounts every surface", () => {
    const first = renderBlocks(approval);
    const second = renderView(ticketModal);
    cleanup();
    expect(first.container.isConnected).toBe(false);
    expect(second.container.isConnected).toBe(false);
  });

  it("registers cleanup with a global afterEach when the runner has one", async () => {
    const registered: Array<() => void> = [];
    vi.stubGlobal("afterEach", (fn: () => void) => registered.push(fn));
    vi.resetModules();
    try {
      const fresh = await import("./render");
      expect(registered).toEqual([fresh.cleanup]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("an element for someone else", () => {
  const identity = { user: { id: "U0EVE" } };
  const button = (label: string, more: object = {}) => ({
    type: "button",
    action_id: label.toLowerCase(),
    text: text(label),
    ...more,
  });
  const icon = (label: string, more: object = {}) => ({
    ...button(label, more),
    type: "icon_button",
    icon: "trash",
  });
  const forAda = { visible_to_user_ids: ["U0ADA"] };
  const why = `isn't rendered: its visible_to_user_ids don't name "U0EVE", the user in identity.`;
  const places = [
    [
      "an actions block",
      { type: "actions", elements: [button("Hidden", forAda), button("One"), button("Two")] },
    ],
    [
      "a card",
      {
        type: "card",
        title: text("Card"),
        // A card draws its danger button first and its primary button last.
        actions: [
          button("Hidden", { ...forAda, style: "danger" }),
          button("One", { style: "primary" }),
          button("Two"),
        ],
      },
    ],
    [
      "a row of context actions",
      { type: "context_actions", elements: [icon("Hidden", forAda), icon("One"), icon("Two")] },
    ],
  ] as const;

  it.each(places)("isn't counted in %s", async (_, block) => {
    const ui = renderBlocks([block] as unknown as AnyBlock[], { identity });
    await ui.click("One");
    await ui.click("Two");
    expect(ui.actions.map((action) => action.action_id)).toEqual(["one", "two"]);
  });

  it.each([
    ...places,
    ["a section", { type: "section", text: text("Plan"), accessory: button("Hidden", forAda) }],
  ] as const)("can't be used in %s, and the error says why", async (_, block) => {
    const ui = renderBlocks([block] as unknown as AnyBlock[], { identity });
    await expect(ui.click("Hidden")).rejects.toThrow(`"hidden" in block block-0 ${why}`);
    expect(() => ui.getElement("hidden")).toThrow(why);
    expect(ui.findElement("hidden")).toBeNull();
    expect(ui.actions).toEqual([]);
  });

  it("leaves a name it shares to the one that shows", async () => {
    const elements = [
      button("Edit", { ...forAda, value: "ada" }),
      button("Edit", { visible_to_user_ids: ["U0EVE"], value: "eve" }),
    ];
    const ui = renderBlocks([{ type: "actions", elements }] as unknown as AnyBlock[], { identity });
    await ui.click("edit");
    expect(ui.lastAction).toMatchObject({ value: "eve" });
  });

  it("doesn't count toward the five an actions block shows at first", async () => {
    const names = ["One", "Two", "Three", "Four", "Five", "Six"];
    const elements = [button("Hidden", forAda), ...names.map((name) => button(name))];
    const ui = renderBlocks([{ type: "actions", elements }] as unknown as AnyBlock[], { identity });
    await ui.click("Six");
    expect(ui.lastAction).toMatchObject({ action_id: "six" });
  });

  const boxes = {
    type: "checkboxes",
    action_id: "boxes",
    options: [option("First", "1")],
    ...forAda,
  };
  const menu = {
    type: "overflow",
    action_id: "menu",
    options: [option("Edit", "edit")],
    ...forAda,
  };
  const cell = (value: string) => ({ type: "raw_text", text: value });
  // Every place that takes an element: a block with one in it, what draws it, and whether it shows.
  const everyPlace: Record<
    NonNullable<Hit["slot"]>["kind"],
    { block: object; id: string; drawn: string; shows: boolean }
  > = {
    actions: {
      block: { type: "actions", elements: [button("Hidden", forAda)] },
      id: "hidden",
      drawn: ".sbk-button",
      shows: false,
    },
    context_actions: {
      block: { type: "context_actions", elements: [icon("Hidden", forAda)] },
      id: "hidden",
      drawn: "button",
      shows: false,
    },
    accessory: {
      block: { type: "section", text: text("Plan"), accessory: boxes },
      id: "boxes",
      drawn: "input",
      shows: false,
    },
    card: {
      block: { type: "card", title: text("Card"), actions: [button("Hidden", forAda)] },
      id: "hidden",
      drawn: ".sbk-button",
      shows: false,
    },
    input: {
      block: { type: "input", label: text("Boxes"), element: boxes },
      id: "boxes",
      drawn: "input",
      shows: true,
    },
    auth_provider: {
      block: {
        type: "auth_provider",
        value: "tracker",
        name: text("Tracker"),
        is_connected: true,
        accessory: menu,
      },
      id: "menu",
      drawn: ".sbk-overflow",
      shows: true,
    },
    cell: {
      block: {
        type: "data_table",
        caption: "Approvals",
        rows: [
          [cell("Request"), cell("Action")],
          [cell("Laptop"), { type: "action_cell", element: button("Hidden", forAda) }],
        ],
      },
      id: "hidden",
      drawn: ".sbk-data-table__cell-action .sbk-button",
      shows: true,
    },
  };

  it.each(Object.entries(everyPlace))(
    "is found where it's drawn, and only there: %s",
    (_, { block, id, drawn, shows }) => {
      const ui = renderBlocks([block] as unknown as AnyBlock[], { identity });
      expect(ui.container.querySelector(drawn) !== null).toBe(shows);
      expect(ui.findElement(id) !== null).toBe(shows);
    },
  );

  it("can be used in a data table's cell", async () => {
    const ui = renderBlocks([everyPlace.cell.block] as unknown as AnyBlock[], { identity });
    await ui.click("Hidden");
    expect(ui.lastAction).toMatchObject({ action_id: "hidden" });
  });

  it("can be used in an input block, and is submitted", async () => {
    const block = { ...everyPlace.input.block, block_id: "fields" };
    const view = { type: "modal", title: text("Form"), submit: text("Save"), blocks: [block] };
    const ui = renderView(view as unknown as ViewLike, { identity });
    await ui.select("boxes", "1");
    const { state } = (await ui.submit()).view;
    expect(state.values.fields?.boxes).toMatchObject({ selected_options: [{ value: "1" }] });
  });

  it("can be used in a connected account's menu", async () => {
    const ui = renderBlocks([everyPlace.auth_provider.block] as unknown as AnyBlock[], {
      identity,
    });
    await ui.select("menu", "edit");
    expect(ui.lastAction).toMatchObject({ action_id: "menu", selected_option: { value: "edit" } });
  });

  it("is left out by the same rule as the renderer's", () => {
    const lists = [undefined, null, "U0EVE", [], ["U0ADA"], ["U0ADA", "U0EVE"]];
    const cases = lists.flatMap((visible_to_user_ids) =>
      [undefined, "U0EVE"].map(
        (viewer) => [{ type: "button", visible_to_user_ids }, viewer] as const,
      ),
    );
    const shown = cases.map(([element, viewer]) => isVisibleTo(element, viewer));
    expect(shown).toEqual(cases.map(([element, viewer]) => drawnFor(element, viewer)));
    // Only a list that names others, for someone it doesn't name.
    expect(cases.filter((_, i) => !shown[i])).toEqual([
      [{ type: "button", visible_to_user_ids: ["U0ADA"] }, "U0EVE"],
    ]);
  });
});

it("finds the button or menu an auth provider draws", () => {
  const options = ["switch", "auth_provider_disconnect", "usage", "scopes", "help", "about"].map(
    (value) => option(`Own ${value}`, value),
  );
  const accessory = {
    type: "overflow",
    action_id: "manage",
    options: [null, { value: "no-text" }, { text: {}, value: "empty" }, ...options],
  };
  const block = { type: "auth_provider", value: "tracker", name: text("Tracker") };
  const shape = (element?: Record<string, unknown>) => ({
    type: element?.type,
    action_id: element?.action_id,
    label: (element?.text as { text?: string } | undefined)?.text,
    options: (element?.options as { value: string; text: { text: string } }[] | undefined)?.map(
      (o) => [o.text.text, o.value],
    ),
  });
  const found = [
    {},
    { is_connected: "yes", accessory },
    { is_connected: true },
    { is_connected: true, accessory: "x" },
    { is_connected: true, accessory },
  ].map((fields) => {
    const payload = { ...block, ...fields };
    const element = shape(walk([payload]).find((hit) => hit.element)?.element);
    expect(element).toEqual(shape({ ...authProviderElement(payload) }));
    return element;
  });
  expect(found.map((element) => element.label ?? element.options)).toEqual([
    "Connect",
    "Connect",
    "Disconnect",
    "Disconnect",
    [
      ["Disconnect", "auth_provider_disconnect"],
      ["Own switch", "switch"],
      ["Own usage", "usage"],
      ["Own scopes", "scopes"],
      ["Own help", "help"],
    ],
  ]);
});

const source = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

/**
 * A numeric constant's value in a source file. Read from the source: exporting these would let the
 * build inline them, and change the main bundle's bytes.
 */
function constant(file: string, name: string): number {
  const match = new RegExp(`^const ${name} = (\\d+);$`, "m").exec(source(file));
  expect(match, `${name} in ${file}`).not.toBeNull();
  return Number(match![1]);
}

it("keeps the copied delays and limits equal to the renderer's", () => {
  const debounce = constant("../elements/Select.tsx", "SUGGESTION_DEBOUNCE_MS");
  expect(SUGGESTION_DELAY).toBeGreaterThan(debounce);
  expect(SUGGESTION_DELAY - debounce).toBeLessThanOrEqual(100);
  expect(source("../elements/Select.tsx")).toContain(`const SLACK_ID = ${String(SLACK_ID)};`);
  expect(DEFAULT_MIN_QUERY_LENGTH).toBe(
    constant("../elements/Select.tsx", "DEFAULT_MIN_QUERY_LENGTH"),
  );
  expect(MAX_STACK).toBe(constant("../context.tsx", "MAX_STACK"));
});

it("waits as long as a dispatching input does", () => {
  expect(CHARACTER_DELAY).toBeGreaterThan(CHARACTER_DISPATCH_DELAY);
  expect(CHARACTER_DELAY - CHARACTER_DISPATCH_DELAY).toBeLessThanOrEqual(100);
});
