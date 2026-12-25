import type { AnyBlock } from "@slack/types";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { type BlockKitTester, cleanup, renderBlocks, renderView } from "./index";

afterEach(cleanup);

const text = (value: string) => ({ type: "plain_text" as const, text: value });
const button = (id: string) => ({ type: "button", action_id: id, text: text(id) });
const buttons = [{ type: "actions", elements: [button("one"), button("two")] }] as AnyBlock[];
const field = (id: string) => ({
  type: "input",
  optional: true,
  block_id: id,
  label: text(id),
  element: { type: "plain_text_input", action_id: id },
});
const form = {
  type: "modal" as const,
  title: text("Form"),
  submit: text("Save"),
  blocks: [field("name"), field("city"), ...buttons] as AnyBlock[],
};
const later = () => new Promise<void>((resolve) => setTimeout(resolve, 5));
const never = () => new Promise<never>(() => {});

/** What the next test in a file does: `act` is one for the whole file, so an open one blocks it. */
async function expectToWork() {
  const ui = renderView(form);
  await ui.type("name", "Ada");
  await ui.click("one");
  expect(ui.lastPayload).toMatchObject({ actions: [{ action_id: "one" }] });
  expect((await ui.submit()).view.state.values).toMatchObject({
    name: { name: { value: "Ada" } },
  });
  ui.unmount();
}

const ids = (ui: BlockKitTester) => ui.actions.map((action) => action.action_id);

describe("calls that overlap", () => {
  it("presses two buttons at once, and the next surface still renders", async () => {
    const ui = renderBlocks(buttons, { onAction: later });
    await Promise.all([ui.click("one"), ui.click("two")]);
    expect(ids(ui)).toEqual(["one", "two"]);
    await expectToWork();
  });

  it("types in two fields at once, and the next surface still renders", async () => {
    const ui = renderView(form);
    await Promise.all([ui.type("name", "Ada"), ui.type("city", "London")]);
    expect((await ui.submit()).view.state.values).toMatchObject({
      name: { name: { value: "Ada" } },
      city: { city: { value: "London" } },
    });
    await expectToWork();
  });

  it("presses a button and submits at once, and the next surface still renders", async () => {
    const ui = renderView(form, { onAction: later, onSubmit: later as () => Promise<undefined> });
    await Promise.all([ui.click("one"), ui.submit()]);
    expect(ui.payloads.map((payload) => payload.type).toSorted()).toEqual([
      "block_actions",
      "view_submission",
    ]);
    await expectToWork();
  });

  it("submits twice at once, and the next surface still renders", async () => {
    const ui = renderView(form, { onSubmit: later as () => Promise<undefined> });
    const calls = await Promise.allSettled([ui.submit(), ui.submit()]);
    expect(calls.map((call) => call.status)).toEqual(["fulfilled", "rejected"]);
    await expectToWork();
  });

  it("submits on two surfaces at once, and the next one still renders", async () => {
    const onSubmit = later as () => Promise<undefined>;
    const [a, b] = [renderView(form, { onSubmit }), renderView(form, { onSubmit })];
    await Promise.all([a.submit(), b.submit()]);
    expect([a.payloads.length, b.payloads.length]).toEqual([1, 1]);
    await expectToWork();
  });

  it("rejects only the call whose handler fails", async () => {
    const failing = renderBlocks(buttons, {
      onAction: async () => {
        await later();
        throw new Error("app unreachable");
      },
    });
    const fine = renderBlocks(buttons, { onAction: later });
    const [first, second] = await Promise.allSettled([failing.click("one"), fine.click("two")]);
    expect(first).toMatchObject({ status: "rejected", reason: { message: "app unreachable" } });
    expect(second.status).toBe("fulfilled");
    await expectToWork();
  });
});

describe("a call on one surface while another one's handler is pending", () => {
  it("goes ahead when the test answers that handler afterwards", async () => {
    let answer = () => {};
    const modal = renderView(form, {
      onSubmit: () => new Promise<undefined>((resolve) => (answer = () => resolve(undefined))),
    });
    const message = renderBlocks(buttons);
    const submitted = modal.submit();
    await later();
    await message.click("one");
    expect(ids(message)).toEqual(["one"]);

    answer();
    expect((await submitted).type).toBe("view_submission");
    await expectToWork();
  });

  it("goes ahead while the handlers of two others are pending", async () => {
    const answers: (() => void)[] = [];
    const onAction = () => new Promise<void>((resolve) => answers.push(resolve));
    const [a, b] = [renderBlocks(buttons, { onAction }), renderBlocks(buttons, { onAction })];
    const option = (value: string) => ({ text: text(value), value });
    const select = {
      type: "static_select",
      action_id: "priority",
      options: [option("low"), option("high")],
    };
    const third = renderBlocks([{ type: "actions", elements: [select] }] as AnyBlock[]);

    const pending = [a.click("one"), b.click("one")];
    await third.select("priority", "high");
    expect(third.lastAction).toMatchObject({ selected_option: { value: "high" } });

    for (const answer of answers) answer();
    await Promise.all(pending);
    await expectToWork();
  });

  it("goes ahead when that handler makes the call itself", async () => {
    const note = renderView(form);
    const modal = renderView(form, {
      onSubmit: async () => {
        await later();
        await note.type("name", "Saved");
        return undefined;
      },
    });
    await modal.submit();
    expect((await note.submit()).view.state.values).toMatchObject({
      name: { name: { value: "Saved" } },
    });
    await expectToWork();
  });
});

describe("a handler that never settles", () => {
  it.each(["onAction", "onSubmit"] as const)(
    "leaves the next surface alone once its own is unmounted (%s)",
    async (handler) => {
      const ui = renderView(form, { [handler]: never });
      const call = handler === "onAction" ? ui.click("one") : ui.submit();
      // Waits for the handler for good, until the runner's `afterEach` unmounts it.
      await Promise.race([call, later()]);
      expect(ui.payloads).toHaveLength(1);
      cleanup();
      await expectToWork();
      await call;
    },
  );

  it("draws new content given while it waits", async () => {
    const ui = renderView(form, { onSubmit: never });
    onTestFinished(cleanup);
    const first = ui.submit();
    await later();
    ui.rerender({ ...form, blocks: [field("Step two")] as AnyBlock[] });
    expect(ui.getText()).toContain("Step two");
    cleanup();
    await first;
  });
});
