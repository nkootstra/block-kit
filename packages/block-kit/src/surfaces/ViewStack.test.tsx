import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ActionContext, type BlockAction, BlockKitProvider } from "../context";
import { clickAsync } from "../elements/test-utils";
import { Message } from "../Message";
import type { ViewLike } from "../payloads";
import { Modal, type ModalView } from "./Modal";

afterEach(cleanup);

const plain = (text: string) => ({ type: "plain_text" as const, text });

const openButton = [
  {
    type: "actions",
    block_id: "launch",
    elements: [{ type: "button", action_id: "open", text: plain("Open form") }],
  },
];

function formView(): ViewLike {
  return {
    type: "modal",
    callback_id: "form",
    title: plain("Form"),
    close: plain("Cancel"),
    submit: plain("Save"),
    blocks: [
      {
        type: "input",
        block_id: "name",
        label: plain("Name"),
        element: { type: "plain_text_input", action_id: "name_input" },
      },
      {
        type: "actions",
        block_id: "more",
        elements: [{ type: "button", action_id: "push", text: plain("More") }],
      },
    ] as ViewLike["blocks"],
  };
}

const detailsView: ViewLike = {
  type: "modal",
  notify_on_close: true,
  title: plain("Details"),
  close: plain("Back"),
  blocks: [{ type: "section", text: plain("Second view") }] as ViewLike["blocks"],
};

/** Opens the form from a message button, pushes the details view from the form's button. */
function app(action: BlockAction, { views }: ActionContext) {
  if (action.action_id === "open") views.open(formView());
  if (action.action_id === "push") views.push(detailsView);
}

function dialog(title: string) {
  return screen.getByRole("heading", { name: title }).closest(".sbk-modal") as HTMLElement;
}

describe("views (modals opened by an interaction)", () => {
  it("opens a modal from a message button, and its actions carry the view container", async () => {
    const onPayload = vi.fn();
    render(
      <BlockKitProvider onAction={app} onPayload={onPayload}>
        <Message blocks={openButton} />
      </BlockKitProvider>,
    );

    expect(screen.queryByRole("heading", { name: "Form" })).toBeNull();
    await clickAsync(screen.getByRole("button", { name: "Open form" }));
    const form = dialog("Form");
    expect(form).toBeTruthy();

    await clickAsync(within(form).getByRole("button", { name: "More" }));
    const payload = onPayload.mock.calls.at(-1)?.[0];
    expect(payload.container).toEqual({ type: "view", view_id: expect.stringMatching(/^V/) });
    expect(payload.view).toMatchObject({ callback_id: "form", id: payload.container.view_id });
  });

  it("pushes a view and goes back to the previous one with its input intact", async () => {
    render(
      <BlockKitProvider onAction={app}>
        <Message blocks={openButton} />
      </BlockKitProvider>,
    );
    await clickAsync(screen.getByRole("button", { name: "Open form" }));
    fireEvent.change(within(dialog("Form")).getByRole("textbox"), { target: { value: "Ada" } });

    await clickAsync(within(dialog("Form")).getByRole("button", { name: "More" }));
    expect(screen.getByText("Second view")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Form" })).toBeNull();

    await clickAsync(screen.getByRole("button", { name: "Back" }));
    expect(screen.queryByText("Second view")).toBeNull();
    expect((within(dialog("Form")).getByRole("textbox") as HTMLInputElement).value).toBe("Ada");
  });

  it("closes the whole stack from the X, reporting is_cleared", async () => {
    const onClose = vi.fn();
    render(
      <BlockKitProvider onAction={app} onClose={onClose}>
        <Message blocks={openButton} />
      </BlockKitProvider>,
    );
    await clickAsync(screen.getByRole("button", { name: "Open form" }));
    await clickAsync(within(dialog("Form")).getByRole("button", { name: "More" }));

    await clickAsync(within(dialog("Details")).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("heading", { name: "Details" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Form" })).toBeNull();
    expect(onClose).toHaveBeenCalledWith(expect.objectContaining({ is_cleared: true }));
  });

  it("applies a submit's response_action: errors keep it open, no response closes it", async () => {
    const onSubmit = vi.fn((payload: { view: { state: { values: Record<string, never> } } }) => {
      const name = (payload.view.state.values as Record<string, Record<string, { value?: string }>>)
        .name?.name_input?.value;
      return name === "Ada"
        ? undefined
        : { response_action: "errors" as const, errors: { name: "That name is taken" } };
    });
    render(
      <BlockKitProvider onAction={app} onSubmit={onSubmit as never}>
        <Message blocks={openButton} />
      </BlockKitProvider>,
    );
    await clickAsync(screen.getByRole("button", { name: "Open form" }));

    // Slack's client catches the empty required field before the app is asked.
    await clickAsync(within(dialog("Form")).getByRole("button", { name: "Save" }));
    expect(within(dialog("Form")).getByText("Please complete this required field.")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(within(dialog("Form")).getByRole("textbox"), { target: { value: "Bob" } });
    await clickAsync(within(dialog("Form")).getByRole("button", { name: "Save" }));
    expect(within(dialog("Form")).getByText("That name is taken")).toBeTruthy();

    fireEvent.change(within(dialog("Form")).getByRole("textbox"), { target: { value: "Ada" } });
    await clickAsync(within(dialog("Form")).getByRole("button", { name: "Save" }));
    expect(screen.queryByRole("heading", { name: "Form" })).toBeNull();
  });

  it("updates the view an externalId names, also when it isn't on top", async () => {
    const onAction = (action: BlockAction, { views }: ActionContext) => {
      if (action.action_id === "open") views.open({ ...formView(), external_id: "form-1" });
      if (action.action_id === "push") {
        views.push(detailsView);
        views.update({ ...formView(), title: plain("Renamed form") }, { externalId: "form-1" });
      }
    };
    render(
      <BlockKitProvider onAction={onAction}>
        <Message blocks={openButton} />
      </BlockKitProvider>,
    );
    await clickAsync(screen.getByRole("button", { name: "Open form" }));
    await clickAsync(within(dialog("Form")).getByRole("button", { name: "More" }));
    expect(dialog("Details")).toBeTruthy();

    await clickAsync(within(dialog("Details")).getByRole("button", { name: "Back" }));
    expect(dialog("Renamed form")).toBeTruthy();
  });

  it("drops the errors an app answered with once it updates the view", async () => {
    const onAction = (action: BlockAction, { views }: ActionContext) => {
      if (action.action_id === "open") views.open(formView());
      if (action.action_id === "push") views.update(formView());
    };
    render(
      <BlockKitProvider
        onAction={onAction}
        onSubmit={() => ({ response_action: "errors", errors: { name: "That name is taken" } })}
      >
        <Message blocks={openButton} />
      </BlockKitProvider>,
    );
    await clickAsync(screen.getByRole("button", { name: "Open form" }));
    fireEvent.change(within(dialog("Form")).getByRole("textbox"), { target: { value: "Ada" } });
    await clickAsync(within(dialog("Form")).getByRole("button", { name: "Save" }));
    expect(screen.getByText("That name is taken")).toBeTruthy();

    await clickAsync(within(dialog("Form")).getByRole("button", { name: "More" }));
    expect(screen.queryByText("That name is taken")).toBeNull();
    expect((within(dialog("Form")).getByRole("textbox") as HTMLInputElement).value).toBe("Ada");
  });

  it("updates a view in place from a dispatch_action input, keeping unchanged inputs", async () => {
    const dispatchingForm = (echo?: string): ViewLike => ({
      ...formView(),
      blocks: [
        ...(formView().blocks as ViewLike["blocks"]),
        {
          type: "input",
          block_id: "echo",
          dispatch_action: true,
          label: plain("Echo"),
          element: { type: "plain_text_input", action_id: "echo_input" },
        },
        ...(echo ? [{ type: "section", text: plain(`You typed: ${echo}`) }] : []),
      ] as ViewLike["blocks"],
    });
    const onAction = (action: BlockAction, { views }: ActionContext) => {
      if (action.action_id === "open") views.open(dispatchingForm());
      if (action.action_id === "echo_input") views.update(dispatchingForm(action.value));
    };
    render(
      <BlockKitProvider onAction={onAction}>
        <Message blocks={openButton} />
      </BlockKitProvider>,
    );
    await clickAsync(screen.getByRole("button", { name: "Open form" }));
    const [name, echo] = within(dialog("Form")).getAllByRole("textbox") as HTMLInputElement[];
    fireEvent.change(name as HTMLInputElement, { target: { value: "Ada" } });
    fireEvent.change(echo as HTMLInputElement, { target: { value: "hello" } });
    await act(async () => {
      fireEvent.keyDown(echo as HTMLInputElement, { key: "Enter" });
    });

    expect(within(dialog("Form")).getByText("You typed: hello")).toBeTruthy();
    const [nameAfter] = within(dialog("Form")).getAllByRole("textbox") as HTMLInputElement[];
    expect(nameAfter?.value).toBe("Ada");
  });

  describe("an input after views.update", () => {
    /** A one-field form; the block's ID is left to the renderer unless given. */
    const field = (
      action_id: string,
      extra: { block_id?: string; initial_value?: string } = {},
    ) => {
      const { block_id, ...element } = extra;
      return {
        ...formView(),
        blocks: [
          {
            type: "input",
            ...(block_id && { block_id }),
            label: plain("Field"),
            element: { type: "plain_text_input", action_id, ...element },
          },
        ] as ViewLike["blocks"],
      };
    };
    /** Opens `first`, types `text` in it, submits it, and gets `second` as the answer. */
    async function typeThenUpdate(first: ViewLike, second: ViewLike, text = "Ada") {
      const onSubmit = vi
        .fn()
        .mockReturnValueOnce({ response_action: "update", view: second })
        .mockReturnValue(undefined);
      render(
        <BlockKitProvider onAction={(_, { views }) => views.open(first)} onSubmit={onSubmit}>
          <Message blocks={openButton} />
        </BlockKitProvider>,
      );
      await clickAsync(screen.getByRole("button", { name: "Open form" }));
      fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
      await clickAsync(screen.getByRole("button", { name: "Save" }));
      return onSubmit;
    }
    const input = () => screen.getByRole<HTMLInputElement>("textbox");

    it("starts empty when its action_id is another", async () => {
      await typeThenUpdate(field("name"), field("email"));
      expect(input().value).toBe("");
    });

    it("shows and submits its initial_value when only its action_id changed", async () => {
      const onSubmit = await typeThenUpdate(
        field("one", { block_id: "b" }),
        field("two", { block_id: "b", initial_value: "new" }),
      );
      expect(input().value).toBe("new");
      await clickAsync(screen.getByRole("button", { name: "Save" }));
      expect(onSubmit.mock.lastCall?.[0].view.state.values.b.two.value).toBe("new");
    });

    it.each([
      ["5.", ""],
      ["5", "5"],
    ])("shows and submits the same once its text %j is in a number input", async (text, value) => {
      const optional = (type: string): ViewLike => {
        const view = field("one", { block_id: "b" });
        const element = { type, action_id: "one", is_decimal_allowed: true };
        const blocks = [{ ...view.blocks?.[0], optional: true, element }] as ViewLike["blocks"];
        return { ...view, blocks };
      };
      const onSubmit = await typeThenUpdate(
        optional("plain_text_input"),
        optional("number_input"),
        text,
      );
      expect(screen.getByRole<HTMLInputElement>("spinbutton").value).toBe(value);
      await clickAsync(screen.getByRole("button", { name: "Save" }));
      expect(onSubmit.mock.lastCall?.[0].view.state.values.b.one).toEqual({
        type: "number_input",
        value,
      });
    });
  });

  describe("errors an app answers with", () => {
    const taken = { response_action: "errors" as const, errors: { name: "That name is taken" } };
    const shown = () => screen.queryByText("That name is taken") !== null;
    const type = (value: string) =>
      fireEvent.change(screen.getByRole("textbox"), { target: { value } });
    const save = () => clickAsync(screen.getByRole("button", { name: "Save" }));

    it.each(["opened through views", "rendered as <Modal>"])(
      "hide in a modal %s once the field changes, and show again on the same answer",
      async (how) => {
        const opened = how === "opened through views";
        render(
          <BlockKitProvider onAction={app} onSubmit={() => taken}>
            {opened ? <Message blocks={openButton} /> : <Modal view={formView() as ModalView} />}
          </BlockKitProvider>,
        );
        if (opened) await clickAsync(screen.getByRole("button", { name: "Open form" }));
        type("Bob");
        await save();
        expect(shown()).toBe(true);
        type("Bo");
        expect(shown()).toBe(false);
        await save();
        expect(shown()).toBe(true);
      },
    );
  });
});

// As Slack's confirm dialog does (extra/actions/more-elements@confirm-focus-tab-1 and
// @confirm-escape). No recording shows Slack's own modal.
describe("an opened modal as a dialog", () => {
  /** A page with a field to open the modal from: it keeps the focus while the app answers. */
  function renderPage(
    view: ViewLike,
    props: { onClose?: () => void; resolvers?: { user: () => string } } = {},
  ) {
    let api: ActionContext["views"] | undefined;
    const page = render(
      <BlockKitProvider
        onAction={(action, context) => {
          api = context.views;
          if (action.action_id === "open") context.views.open(view);
          if (action.action_id === "push") context.views.push(detailsView);
        }}
        {...props}
      >
        <button type="button">Page control</button>
        <Message blocks={openButton} />
      </BlockKitProvider>,
    );
    return { ...page, views: () => api! };
  }

  async function openFrom(opener: HTMLElement) {
    // The opener has the focus when the app's answer opens the modal.
    const button = screen.getByRole("button", { name: "Open form" });
    button.addEventListener("click", () => queueMicrotask(() => opener.focus()), { once: true });
    await clickAsync(button);
  }

  const pageControl = () => screen.getByRole("button", { name: "Page control" });

  it("is a modal dialog named by its title", async () => {
    renderPage(formView());
    await openFrom(pageControl());
    const modal = screen.getByRole("dialog", { name: "Form" });
    expect(modal.getAttribute("aria-modal")).toBe("true");
    expect(modal.className).toContain("sbk-modal");
  });

  it("takes the focus as it opens and gives it back to what opened it", async () => {
    renderPage(formView());
    await openFrom(pageControl());
    expect(document.activeElement).toBe(dialog("Form"));
    await clickAsync(within(dialog("Form")).getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(pageControl());
  });

  it("leaves the focus on the field with focus_on_load", async () => {
    const view = formView();
    (view.blocks as { element?: object }[])[0]!.element = {
      type: "plain_text_input",
      action_id: "name_input",
      focus_on_load: true,
    };
    renderPage(view);
    await openFrom(pageControl());
    expect(document.activeElement).toBe(within(dialog("Form")).getByRole("textbox"));
  });

  it("moves the focus to a pushed view and back to where it was", async () => {
    renderPage(formView());
    await openFrom(pageControl());
    const field = within(dialog("Form")).getByRole("textbox");
    act(() => field.focus());
    await clickAsync(within(dialog("Form")).getByRole("button", { name: "More" }));
    expect(document.activeElement).toBe(dialog("Details"));
    await clickAsync(screen.getByRole("button", { name: "Back" }));
    expect(document.activeElement).toBe(field);
  });

  it("closes on Escape as its X does", async () => {
    const onClose = vi.fn();
    renderPage(formView(), { onClose });
    await openFrom(pageControl());
    await clickAsync(within(dialog("Form")).getByRole("button", { name: "More" }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith(expect.objectContaining({ is_cleared: true }));
  });

  it("closes a profile card on the first Escape and itself on the next", async () => {
    const blocks = [{ type: "section", text: { type: "mrkdwn", text: "Ask <@U0123456789>" } }];
    renderPage(
      { ...formView(), blocks: blocks as ViewLike["blocks"] },
      {
        resolvers: { user: () => "ada" },
      },
    );
    await openFrom(pageControl());
    const mention = within(dialog("Form")).getByRole("button", { name: "@ada" });
    fireEvent.click(mention);
    expect(screen.getAllByRole("dialog")).toHaveLength(2);
    fireEvent.keyDown(mention, { key: "Escape" });
    expect(screen.getAllByRole("dialog")).toEqual([dialog("Form")]);
    fireEvent.keyDown(mention, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  const options = ["Red", "Blue"].map((text) => ({
    text: { type: "plain_text", text },
    value: text,
  }));
  // Each opens a layer that is drawn at the end of the page; `opens` is what a click opens it from.
  const layers = [
    { element: { type: "datepicker" }, opens: ".sbk-datepicker__input" },
    { element: { type: "datetimepicker" }, opens: ".sbk-datepicker__input" },
    { element: { type: "datetimepicker" }, opens: '[role="combobox"]' },
    { element: { type: "timepicker" }, opens: '[role="combobox"]' },
    { element: { type: "static_select", options }, opens: ".sbk-select__control" },
    {
      element: { type: "multi_static_select", options },
      opens: ".sbk-select__input",
    },
    { element: { type: "overflow", options }, opens: ".sbk-overflow__button" },
  ];
  for (const { element, opens } of layers) {
    it(`closes an open ${element.type} (${opens}) before itself, wherever the focus is`, async () => {
      const picker = { ...element, action_id: "a" };
      const label = { type: "plain_text", text: "Pick" };
      const blocks =
        element.type === "overflow"
          ? [{ type: "actions", elements: [picker] }]
          : [{ type: "input", label, element: picker }];
      renderPage({ ...formView(), blocks: blocks as unknown as ViewLike["blocks"] });
      await openFrom(pageControl());
      const close = within(dialog("Form")).getByRole("button", { name: "Close" });
      const layer = () => document.querySelector(".sbk-popover");

      for (const target of [close, document.body]) {
        await clickAsync(dialog("Form").querySelector(opens)!);
        act(() =>
          target === close ? close.focus() : (document.activeElement as HTMLElement).blur(),
        );
        expect(layer()).not.toBeNull();
        fireEvent.keyDown(target, { key: "Escape" });
        expect(layer()).toBeNull();
        expect(document.activeElement).toBe(target);
        expect(dialog("Form")).toBeTruthy();
      }
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  }

  it("closes on Escape after a click beside it", async () => {
    renderPage(formView());
    await openFrom(pageControl());
    act(() => (document.activeElement as HTMLElement).blur());
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leaves Escape to an input method that is composing", async () => {
    renderPage(formView());
    await openFrom(pageControl());
    const field = within(dialog("Form")).getByRole("textbox");
    fireEvent.keyDown(field, { key: "Escape", isComposing: true });
    // Safari has ended the composition by then: only the key code tells.
    fireEvent.keyDown(field, { key: "Escape", keyCode: 229 });
    expect(screen.getByRole("dialog", { name: "Form" })).toBeTruthy();
  });

  it("leaves a modal rendered on its own a still", () => {
    const onClose = vi.fn();
    render(
      <BlockKitProvider onClose={onClose}>
        <Modal view={formView() as ModalView} />
      </BlockKitProvider>,
    );
    const modal = dialog("Form");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(modal.hasAttribute("tabindex")).toBe(false);
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(within(modal).getByRole("textbox"), { key: "Escape" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });
});
