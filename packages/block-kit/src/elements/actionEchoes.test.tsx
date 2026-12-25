import type { AnyBlock } from "@slack/types";
import { afterEach, describe, expect, it } from "vitest";
import { type BlockKitTester, cleanup, renderBlocks } from "../testing/index";

afterEach(cleanup);

const text = (value: string) => ({ type: "plain_text", text: value, emoji: true });
const option = (value: string) => ({ text: text(value), value });
const confirm = {
  title: text("Sure?"),
  text: text("Everyone sees it."),
  confirm: text("Yes"),
  deny: text("No"),
};
const options = [option("alpha"), option("bravo")];
const inActions = (element: object) =>
  [{ type: "actions", elements: [{ action_id: "it", ...element }] }] as AnyBlock[];

describe("an action of an element with a confirm", () => {
  const select = (value: string) => (ui: BlockKitTester) => ui.select("it", value);
  it.each<[string, object, (ui: BlockKitTester) => Promise<unknown>]>([
    // The users, channels and external selects aren't recorded.
    ["static_select", { options }, select("bravo")],
    ["datepicker", {}, (ui) => ui.pickDate("it", "2026-01-16")],
    ["radio_buttons", { options }, select("bravo")],
    ["overflow", { options }, select("bravo")],
    ["timepicker", {}, (ui) => ui.pickTime("it", "11:00")],
    ["datetimepicker", {}, (ui) => ui.pickTime("it", "11:00")],
    ["users_select", {}, select("U0123456789")],
    ["conversations_select", {}, select("C0123456789")],
    ["channels_select", {}, select("C0123456789")],
    ["external_select", { min_query_length: 0 }, select("bravo")],
  ])("sends it back from a %s", async (type, more, use) => {
    const ui = renderBlocks(inActions({ type, ...more, confirm }), {
      onOptions: () => ({ options: options as never }),
    });
    await use(ui);
    expect(ui.lastAction).toMatchObject({ type, confirm });
  });

  // A multi static select is recorded (extra/actions/multi-confirm@side-yes), the others inferred.
  it.each([
    ["multi_static_select", { options }, "bravo"],
    ["multi_users_select", {}, "U0123456789"],
    ["multi_conversations_select", {}, "C0123456789"],
  ])("sends it back from a %s beside a section", async (type, more, value) => {
    const accessory = { type, action_id: "it", ...more, confirm };
    const ui = renderBlocks([{ type: "section", text: text("Stages"), accessory }] as AnyBlock[]);
    await ui.select("it", value);
    expect(ui.lastAction).toMatchObject({ type, confirm });
  });

  // A select, a date picker and a date-time picker are recorded (extra/modal/input-confirm and
  // datetime-confirm), the others inferred.
  it.each<[string, object, (ui: BlockKitTester) => Promise<unknown>]>([
    ["static_select", { options }, select("bravo")],
    ["datepicker", {}, (ui) => ui.pickDate("it", "2026-01-16")],
    ["datetimepicker", {}, (ui) => ui.pickTime("it", "11:00")],
    ["timepicker", {}, (ui) => ui.pickTime("it", "11:00")],
    ["radio_buttons", { options }, select("bravo")],
    ["checkboxes", { options }, select("bravo")],
    ["users_select", {}, select("U0123456789")],
  ])("leaves it out for a %s in an input block", async (type, more, use) => {
    const element = { type, action_id: "it", ...more, confirm };
    const ui = renderBlocks([
      { type: "input", dispatch_action: true, label: text("It"), element },
    ] as AnyBlock[]);
    await use(ui);
    expect(ui.lastAction).toMatchObject({ type, action_id: "it" });
    expect(ui.lastAction).not.toHaveProperty("confirm");
  });

  it.each(["multi_static_select", "multi_external_select"])(
    "sends initial_options back from a %s in an input block, and no confirm",
    async (type) => {
      const element = { type, options, initial_options: options, confirm, action_id: "it" };
      const ui = renderBlocks([
        { type: "input", dispatch_action: true, label: text("Stages"), element },
      ] as AnyBlock[]);
      await ui.deselect("it", "bravo");
      expect(ui.lastAction).toMatchObject({
        initial_options: options,
        selected_options: [options[0]],
      });
      expect(ui.lastAction).not.toHaveProperty("confirm");
    },
  );
});
