import type { AnyBlock } from "@slack/types";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ActionContext,
  type BlockAction,
  BlockKitProvider,
  type StateValues,
  useBlockKit,
} from "./context";
import { clickAgainAsync, clickAsync } from "./elements/test-utils";
import { Message } from "./Message";
import type { ViewLike } from "./payloads";
import { Modal, type ModalView } from "./surfaces/Modal";

afterEach(cleanup);

const plain = (text: string) => ({ type: "plain_text" as const, text });

/** A datepicker without a `block_id` to tell it by, as most payloads leave it out. */
const due = (initial_date: string) =>
  ({
    type: "actions",
    elements: [{ type: "datepicker", action_id: "due", initial_date }],
  }) as AnyBlock;

const send = (label: string) =>
  ({
    type: "actions",
    block_id: "send",
    elements: [{ type: "button", action_id: "send", text: plain(label) }],
  }) as AnyBlock;

/** Every date in a `state.values`, whatever the generated IDs are. */
const dates = (state: StateValues) =>
  Object.values(state)
    .flatMap((block) => Object.values(block))
    .map((value) => value.selected_date)
    .filter(Boolean);

describe("the state of a surface", () => {
  it.each<[string, Parameters<typeof Message>[0]]>([
    [
      "an attachment",
      {
        message: {
          blocks: [due("2026-01-01"), send("Send")],
          attachments: [{ blocks: [due("2026-02-02")] }, { blocks: [due("2026-03-03")] }],
        },
      },
    ],
    [
      "a container",
      {
        blocks: [
          due("2026-01-01"),
          { type: "container", child_blocks: [due("2026-02-02")] } as never,
          { type: "container", child_blocks: [due("2026-03-03")] } as never,
          send("Send"),
        ],
      },
    ],
  ])("keeps the value of a block apart from one in %s, without block_ids", async (_, message) => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Message {...message} />
      </BlockKitProvider>,
    );
    await clickAsync(screen.getByRole("button", { name: "Send" }));
    expect(dates(onAction.mock.lastCall?.[1].state).toSorted()).toEqual([
      "2026-01-01",
      "2026-02-02",
      "2026-03-03",
    ]);
  });

  describe("with two messages under one provider", () => {
    function renderTwo(props: Partial<Parameters<typeof BlockKitProvider>[0]>) {
      const tree = (second: boolean) => (
        <BlockKitProvider {...props}>
          <Message ts="1" blocks={[due("2026-01-01"), send("Send first")]} />
          {second && <Message ts="2" blocks={[due("2026-02-02"), send("Send second")]} />}
          {props.children}
        </BlockKitProvider>
      );
      const { rerender } = render(tree(true));
      return { removeSecond: () => rerender(tree(false)) };
    }

    it("sends each message's own values only", async () => {
      const onAction = vi.fn();
      const onPayload = vi.fn();
      renderTwo({ onAction, onPayload });
      await clickAsync(screen.getByRole("button", { name: "Send first" }));
      expect(dates(onAction.mock.lastCall?.[1].state)).toEqual(["2026-01-01"]);
      expect(dates(onPayload.mock.lastCall?.[0].state.values)).toEqual(["2026-01-01"]);
    });

    it("forgets a message that is gone", () => {
      let seen: StateValues = {};
      function Reader() {
        seen = useBlockKit().state;
        return null;
      }
      const { removeSecond } = renderTwo({ children: <Reader /> });
      expect(dates(seen)).toEqual(["2026-02-02"]);
      removeSecond();
      expect(dates(seen)).toEqual(["2026-01-01"]);
    });
  });

  it("leaves a message's values out of a modal's submission", async () => {
    const onSubmit = vi.fn();
    render(
      <BlockKitProvider onSubmit={onSubmit}>
        <Message blocks={[due("2026-01-01")]} />
        <Modal
          view={{
            type: "modal",
            title: plain("Form"),
            submit: plain("Save"),
            blocks: [
              {
                type: "input",
                label: plain("Name"),
                element: { type: "plain_text_input", action_id: "name" },
              },
            ],
          }}
        />
      </BlockKitProvider>,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Ada" } });
    await clickAsync(screen.getByRole("button", { name: "Save" }));
    expect(Object.values(onSubmit.mock.lastCall?.[0].view.state.values)).toEqual([
      { name: { type: "plain_text_input", value: "Ada" } },
    ]);
  });

  it("tells onStateChange a modal's own values only when `views` opened it", async () => {
    const onStateChange = vi.fn();
    render(
      <BlockKitProvider
        onStateChange={onStateChange}
        onAction={(_action, { views }) => {
          views.open({
            type: "modal",
            title: plain("Form"),
            blocks: [due("2026-03-03"), { ...due("2026-04-04"), block_id: "later" } as AnyBlock],
          });
        }}
      >
        <Message ts="1" blocks={[due("2026-01-01"), send("Open")]} />
        <Message ts="2" blocks={[{ ...due("2026-02-02"), block_id: "second" } as AnyBlock]} />
      </BlockKitProvider>,
    );
    expect(dates(onStateChange.mock.lastCall?.[0])).toEqual(["2026-01-01", "2026-02-02"]);
    await clickAsync(screen.getByRole("button", { name: "Open" }));
    expect(dates(onStateChange.mock.lastCall?.[0])).toEqual(["2026-03-03", "2026-04-04"]);
  });

  describe("after an update", () => {
    const input = (block_id: string, element: object) => ({
      type: "input",
      block_id,
      label: plain(block_id),
      element: { action_id: "value", ...element },
    });
    const form = (...blocks: object[]): ViewLike => ({
      type: "modal",
      title: plain("Form"),
      submit: plain("Save"),
      blocks: blocks as ViewLike["blocks"],
    });
    const text = { type: "plain_text_input" };

    /** Submits `first` once it's filled in, gets `second` for an answer, and submits that too. */
    async function submitTwice(first: ViewLike, second: ViewLike) {
      const onSubmit = vi
        .fn()
        .mockReturnValueOnce({ response_action: "update", view: second })
        .mockReturnValue(undefined);
      render(
        <BlockKitProvider onSubmit={onSubmit}>
          <Modal view={first as ModalView} />
        </BlockKitProvider>,
      );
      for (const box of screen.getAllByRole("textbox")) {
        fireEvent.change(box, { target: { value: "Ada" } });
      }
      await clickAsync(screen.getByRole("button", { name: "Save" }));
      await clickAsync(screen.getByRole("button", { name: "Save" }));
      return onSubmit.mock.lastCall?.[0].view.state.values as StateValues;
    }

    it("submits nothing for an input the view no longer has", async () => {
      const values = await submitTwice(
        form(input("name", text), input("team", text)),
        form(input("team", text)),
      );
      expect(values).toEqual({ team: { value: { type: "plain_text_input", value: "Ada" } } });
    });

    it("submits an input's empty value when it took the place of another type", async () => {
      const values = await submitTwice(
        form(input("due", text)),
        form({ ...input("due", { type: "datepicker" }), optional: true }),
      );
      expect(values).toEqual({ due: { value: { type: "datepicker", selected_date: null } } });
    });

    it("drops a value of the blocks a message's update replaced, and says so", async () => {
      const onAction = vi.fn((_: BlockAction, { message }: ActionContext) =>
        message?.update({ blocks: [send("Again")] }),
      );
      const onStateChange = vi.fn();
      render(
        <BlockKitProvider onAction={onAction} onStateChange={onStateChange}>
          <Message blocks={[due("2026-01-01"), send("Send")]} />
        </BlockKitProvider>,
      );
      await clickAsync(screen.getByRole("button", { name: "Send" }));
      expect(onStateChange).toHaveBeenLastCalledWith({});
      await clickAgainAsync(screen.getByRole("button", { name: "Again" }));
      expect(onAction.mock.lastCall?.[1].state).toEqual({});
    });

    it("keeps the value of an input in a container that is collapsed", async () => {
      const onAction = vi.fn();
      const blocks = (label: string) => [
        {
          type: "container",
          title: plain("More"),
          is_collapsible: true,
          child_blocks: [due("2026-01-01")],
        } as never,
        send(label),
      ];
      const tree = (label: string) => (
        <BlockKitProvider onAction={onAction}>
          <Message blocks={blocks(label)} />
        </BlockKitProvider>
      );
      const { rerender } = render(tree("Send"));
      await clickAsync(screen.getByRole("button", { name: "More" }));
      rerender(tree("Again"));
      await clickAsync(screen.getByRole("button", { name: "Again" }));
      expect(dates(onAction.mock.lastCall?.[1].state)).toEqual(["2026-01-01"]);
    });
  });
});
