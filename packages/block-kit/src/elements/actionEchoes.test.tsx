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
    // The date-time picker and the users, channels and external selects aren't recorded.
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

  it.each(["multi_static_select", "multi_external_select"])(
    "sends initial_options back from a %s, and no confirm",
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
