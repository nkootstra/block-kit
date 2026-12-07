import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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
});
