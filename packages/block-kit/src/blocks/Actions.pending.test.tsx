import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider, type BlockKitProviderProps } from "../context";
import { Message } from "../Message";
import { clickAsync } from "../elements/test-utils";

afterEach(cleanup);

const button = (action_id: string) => ({
  type: "button",
  action_id,
  text: { type: "plain_text", text: action_id },
});

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderBlocks(blocks: unknown[], props: Omit<BlockKitProviderProps, "children">) {
  return render(
    <BlockKitProvider {...props}>
      <Message blocks={blocks as never} />
    </BlockKitProvider>,
  );
}

const actions = { type: "actions", block_id: "decision", elements: [button("approve")] };
const spinner = (container: HTMLElement) => container.querySelector(".sbk-actions__spinner");

describe("pending actions", () => {
  it("shows a spinner after the block's elements until onAction's promise settles", async () => {
    const work = deferred();
    const { container, getByText } = renderBlocks([actions], { onAction: () => work.promise });
    expect(spinner(container)).toBeNull();

    await clickAsync(getByText("approve"));
    const block = container.querySelector(".sbk-actions");
    expect(block?.lastElementChild).toBe(spinner(container));
    expect(block?.getAttribute("aria-busy")).toBe("true");

    await act(async () => work.resolve());
    expect(spinner(container)).toBeNull();
    expect(block?.hasAttribute("aria-busy")).toBe(false);
  });

  it("ends the spinner when the promise rejects", async () => {
    const work = deferred();
    const { container, getByText } = renderBlocks([actions], { onAction: () => work.promise });
    await clickAsync(getByText("approve"));
    await act(async () => work.reject(new Error("app down")));
    expect(spinner(container)).toBeNull();
  });

  it("waits for onPayload too", async () => {
    const work = deferred();
    const { container, getByText } = renderBlocks([actions], {
      onAction: () => {},
      onPayload: () => work.promise,
    });
    await clickAsync(getByText("approve"));
    expect(spinner(container)).not.toBeNull();
    await act(async () => work.resolve());
    expect(spinner(container)).toBeNull();
  });

  it("shows nothing for a handler that returns no promise, or a value", async () => {
    const { container, getByText } = renderBlocks([actions], { onAction: (a) => a });
    await clickAsync(getByText("approve"));
    expect(spinner(container)).toBeNull();
  });

  it("only marks the block the action came from", async () => {
    const work = deferred();
    const { container, getByText } = renderBlocks(
      [actions, { type: "actions", block_id: "other", elements: [button("other")] }],
      { onAction: () => work.promise },
    );
    await clickAsync(getByText("approve"));
    expect(container.querySelectorAll(".sbk-actions__spinner")).toHaveLength(1);
    expect(container.querySelector(".sbk-actions")?.contains(spinner(container))).toBe(true);
    await act(async () => work.resolve());
  });

  it("copes with the handler replacing the message before its promise settles", async () => {
    const work = deferred();
    const { container, getByText } = renderBlocks([actions], {
      onAction: (_, { message }) => {
        message?.update({ blocks: [{ type: "section", text: { type: "mrkdwn", text: "Done" } }] });
        return work.promise;
      },
    });
    await clickAsync(getByText("approve"));
    expect(container.querySelector(".sbk-actions")).toBeNull();
    await act(async () => work.resolve());
    expect(getByText("Done")).toBeTruthy();
  });

  it("shows it beside a section's accessory", async () => {
    const work = deferred();
    const { container, getByText } = renderBlocks(
      [{ type: "section", text: { type: "mrkdwn", text: "Request" }, accessory: button("open") }],
      { onAction: () => work.promise },
    );
    await clickAsync(getByText("open"));
    const accessory = container.querySelector(".sbk-section__accessory");
    expect(accessory?.lastElementChild?.classList.contains("sbk-section__spinner")).toBe(true);
    expect(accessory?.getAttribute("aria-busy")).toBe("true");
    await act(async () => work.resolve());
    expect(container.querySelector(".sbk-section__spinner")).toBeNull();
  });

  // Inferred, not recorded: a button whose value or url changed is a new one.
  describe("when an update changes the button", () => {
    const never = () => new Promise<void>(() => {});
    const approve = (value: string, label = "Approve") => ({
      type: "button",
      action_id: "approve",
      text: { type: "plain_text", text: label },
      value,
    });
    const section = (value: string, extra: object = {}) => ({
      type: "section",
      text: { type: "mrkdwn", text: `Request ${value}` },
      accessory: { ...approve(value), ...extra },
    });
    const page = (number: string) => ({
      type: "actions",
      block_id: "pages",
      elements: [approve(number, `Page ${number}`)],
    });
    /** Renders `before`, whose first press updates the message to `after` and never settles. */
    function renderUpdating(before: unknown[], after: unknown[]) {
      const sent: unknown[] = [];
      const view = renderBlocks(before, {
        onAction: (action, { message }) => {
          sent.push((action as { value?: string }).value);
          if (sent.length === 1) message?.update({ blocks: after as never });
          return never();
        },
      });
      return { ...view, sent };
    }

    it("starts the button that takes a removed block's place fresh, without a spinner", async () => {
      const { container, getAllByRole, getByRole, sent } = renderUpdating(
        [section("A"), section("B")],
        [section("B")],
      );
      await clickAsync(getAllByRole("button")[0] as HTMLElement);
      const button = getByRole("button");
      expect(button.hasAttribute("aria-disabled")).toBe(false);
      expect(container.querySelector(".sbk-section__spinner")).toBeNull();
      await clickAsync(button);
      expect(sent).toEqual(["A", "B"]);
      expect(container.querySelectorAll(".sbk-section__spinner")).toHaveLength(1);
    });

    it("starts a button with the same IDs and another value fresh, and leaves it the focus", async () => {
      const { container, getByRole, sent } = renderUpdating([page("1")], [page("2")]);
      const button = getByRole("button");
      button.focus();
      await clickAsync(button);
      expect(getByRole("button", { name: "Page 2" })).toBe(document.activeElement);
      expect(button.hasAttribute("aria-disabled")).toBe(false);
      expect(spinner(container)).toBeNull();
      await clickAsync(getByRole("button"));
      expect(sent).toHaveLength(2);
    });

    it.each([
      ["label", { text: { type: "plain_text", text: "Save" } }],
      ["text that can't be read, and no action_id", { text: 7, action_id: undefined }],
    ])("sends one action for a double click on a button with a %s", async (_, extra) => {
      const save = { ...approve("doc"), value: undefined, ...extra };
      const saving = {
        ...save,
        text: { type: "plain_text", text: "Saving…" },
        style: "primary",
        confirm: { title: { type: "plain_text", text: "Again?" } },
      };
      const actions = (element: object) => ({ type: "actions", elements: [element] });
      const { container, getByRole, sent } = renderUpdating([actions(save)], [actions(saving)]);
      const press = () => clickAsync(getByRole("button"));
      vi.useFakeTimers();
      try {
        await press();
        expect(getByRole("button").textContent).toBe("Saving…");
        expect(getByRole("button").getAttribute("aria-disabled")).toBe("true");
        expect(spinner(container)).not.toBeNull();
        await press();
        expect(sent).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("shows the spinner for a button without a text or an action_id", async () => {
      const bare = { type: "actions", elements: [{ type: "button", text: 7 }] };
      const { container, getByRole } = renderUpdating([bare], [bare]);
      await clickAsync(getByRole("button"));
      expect(spinner(container)).not.toBeNull();
    });

    it("keeps the button waiting when the payload is equal, only built again", async () => {
      vi.useFakeTimers();
      try {
        // As Slack echoes it, with the keys in another order.
        const echoed = { text: { emoji: true, text: "Approve", type: "plain_text" } };
        const { container, getByRole, sent } = renderUpdating(
          [section("A")],
          [section("A", echoed), { type: "divider" }],
        );
        await clickAsync(getByRole("button"));
        expect(container.querySelector(".sbk-divider")).not.toBeNull();
        expect(getByRole("button").getAttribute("aria-disabled")).toBe("true");
        await act(async () => void vi.advanceTimersByTime(1000));
        await clickAsync(getByRole("button"));
        expect(sent).toEqual(["A"]);
        expect(container.querySelectorAll(".sbk-section__spinner")).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps the new button waiting for its own request when the old one's settles", async () => {
      vi.useFakeTimers();
      try {
        const first = deferred();
        const onAction = vi
          .fn((_: unknown, _context: unknown): Promise<void> => never())
          .mockImplementationOnce((_, context) => {
            const { message } = context as { message: { update: (m: object) => void } };
            message.update({ blocks: [page("2")] });
            return first.promise;
          });
        const { container, getByRole } = renderBlocks([page("1")], { onAction });
        await clickAsync(getByRole("button"));
        await clickAsync(getByRole("button"));
        await act(async () => first.resolve());
        await act(async () => void vi.advanceTimersByTime(1000));
        await clickAsync(getByRole("button"));
        expect(onAction).toHaveBeenCalledTimes(2);
        expect(spinner(container)).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
