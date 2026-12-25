import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ActionContext,
  type BlockAction,
  BlockKitProvider,
  type SubmitResult,
  type ViewsApi,
} from "../context";
import { clickAgainAsync, clickAsync } from "../elements/test-utils";
import { Message } from "../Message";
import type { buildViewSubmissionPayload, ViewLike } from "../payloads";
import { VALIDATION_MESSAGES } from "../validation";
import { HomeTab } from "./HomeTab";
import { Modal } from "./Modal";

afterEach(cleanup);

const plain = (text: string) => ({ type: "plain_text" as const, text });

function buttonBlock(actionId: string, label: string) {
  return {
    type: "actions",
    elements: [{ type: "button", action_id: actionId, text: plain(label) }],
  };
}

function home(greeting: string): ViewLike & { type: "home" } {
  return {
    type: "home",
    blocks: [
      { type: "section", text: plain(greeting) },
      buttonBlock("refresh", "Refresh"),
    ] as ViewLike["blocks"],
  };
}

function nameModal(extra: ViewLike["blocks"] = []): ViewLike {
  return {
    type: "modal",
    callback_id: "rename",
    title: plain("Rename"),
    submit: plain("Save"),
    close: plain("Cancel"),
    blocks: [
      {
        type: "input",
        block_id: "name",
        label: plain("Name"),
        element: { type: "plain_text_input", action_id: "name_input" },
      },
      ...extra,
    ] as ViewLike["blocks"],
  };
}

describe("views.publish / views.update on a <HomeTab>", () => {
  it("republishes the Home tab from one of its own actions", async () => {
    let count = 0;
    const onAction = (_: BlockAction, { views }: ActionContext) => {
      count += 1;
      views.publish(home(`Refreshed ${count}x`));
    };
    render(
      <BlockKitProvider surface="home" onAction={onAction}>
        <HomeTab view={home("Welcome back")} />
      </BlockKitProvider>,
    );

    await clickAsync(screen.getByRole("button", { name: "Refresh" }));
    expect(screen.getByText("Refreshed 1x")).toBeTruthy();
    await clickAgainAsync(screen.getByRole("button", { name: "Refresh" }));
    expect(screen.getByText("Refreshed 2x")).toBeTruthy();
  });

  it("publishes to the Home tab from a message action, and a new view prop wins again", async () => {
    const onAction = (_: BlockAction, { views }: ActionContext) =>
      views.publish(home("Published from a message"));
    const tree = (view: ReturnType<typeof home>) => (
      <BlockKitProvider onAction={onAction}>
        <Message blocks={[buttonBlock("go", "Publish")] as never} />
        <HomeTab view={view} />
      </BlockKitProvider>
    );
    const { rerender } = render(tree(home("Welcome back")));

    await clickAsync(screen.getByRole("button", { name: "Publish" }));
    expect(screen.getByText("Published from a message")).toBeTruthy();

    rerender(tree(home("Edited in the editor")));
    expect(screen.getByText("Edited in the editor")).toBeTruthy();
  });

  it("shows the original again, not the app's old view, when the view changes and back", async () => {
    const onAction = (_: BlockAction, { views }: ActionContext) => views.publish(home("Published"));
    const tree = (greeting: string) => (
      <BlockKitProvider surface="home" onAction={onAction}>
        <HomeTab view={home(greeting)} />
      </BlockKitProvider>
    );
    const { rerender } = render(tree("First"));
    await clickAsync(screen.getByRole("button", { name: "Refresh" }));
    expect(screen.getByText("Published")).toBeTruthy();

    rerender(tree("Second"));
    rerender(tree("First"));
    expect(screen.getByText("First")).toBeTruthy();
    expect(screen.queryByText("Published")).toBeNull();
  });

  it("carries the updated view's hash in later payloads", async () => {
    const onPayload = vi.fn();
    const onAction = (_: BlockAction, { views }: ActionContext) => views.update(home("Updated"));
    render(
      <BlockKitProvider surface="home" onAction={onAction} onPayload={onPayload}>
        <HomeTab view={{ ...home("Welcome back"), id: "VHOME", hash: "1.first" }} />
      </BlockKitProvider>,
    );

    await clickAsync(screen.getByRole("button", { name: "Refresh" }));
    expect(onPayload.mock.calls[0]?.[0].view).toMatchObject({ id: "VHOME", hash: "1.first" });
    await clickAgainAsync(screen.getByRole("button", { name: "Refresh" }));
    const after = onPayload.mock.calls[1]?.[0].view;
    expect(after).toMatchObject({ id: "VHOME" });
    expect(after.hash).not.toBe("1.first");
  });
});

describe("a standalone <Modal>", () => {
  it("applies views.update from one of its own actions", async () => {
    const onAction = (_: BlockAction, { views }: ActionContext) =>
      views.update(nameModal([{ type: "section", text: plain("More options") }] as never));
    render(
      <BlockKitProvider onAction={onAction}>
        <Modal view={nameModal([buttonBlock("more", "Show more")] as never) as never} />
      </BlockKitProvider>,
    );

    await clickAsync(screen.getByRole("button", { name: "Show more" }));
    expect(screen.getByText("More options")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("shows response_action errors, then swaps in a response_action update", async () => {
    const onSubmit = vi.fn((payload: { view: { state: { values: StateJson } } }) => {
      const name = payload.view.state.values.name?.name_input?.value;
      if (name === "taken") {
        return { response_action: "errors" as const, errors: { name: "That name is taken" } };
      }
      return {
        response_action: "update" as const,
        view: { ...nameModal(), blocks: [{ type: "section", text: plain(`Saved ${name}`) }] },
      };
    });
    render(
      <BlockKitProvider onSubmit={onSubmit as never}>
        <Modal view={nameModal() as never} />
      </BlockKitProvider>,
    );

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "taken" } });
    await clickAsync(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("That name is taken")).toBeTruthy();

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Ada" } });
    await clickAsync(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Saved Ada")).toBeTruthy();
    expect(screen.queryByText("That name is taken")).toBeNull();
  });

  it("hides a client-side error once its field changes", async () => {
    const onSubmit = vi.fn();
    render(
      <BlockKitProvider onSubmit={onSubmit}>
        <Modal view={nameModal() as never} />
      </BlockKitProvider>,
    );

    await clickAsync(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText(VALIDATION_MESSAGES.required)).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "A" } });
    expect(screen.queryByText(VALIDATION_MESSAGES.required)).toBeNull();
  });

  it("marks an empty required field invalid until it changes", async () => {
    render(
      <BlockKitProvider onSubmit={vi.fn()}>
        <Modal view={nameModal() as never} />
      </BlockKitProvider>,
    );
    const field = screen.getByRole("textbox");

    await clickAsync(screen.getByRole("button", { name: "Save" }));
    expect(field.getAttribute("aria-invalid")).toBe("true");

    fireEvent.change(field, { target: { value: "A" } });
    expect(field.hasAttribute("aria-invalid")).toBe(false);
  });

  it("marks a field the app rejects invalid", async () => {
    render(
      <BlockKitProvider
        onSubmit={() => ({ response_action: "errors", errors: { name: "That name is taken" } })}
      >
        <Modal view={nameModal() as never} />
      </BlockKitProvider>,
    );
    const field = screen.getByRole("textbox");
    fireEvent.change(field, { target: { value: "Ada" } });

    await clickAsync(screen.getByRole("button", { name: "Save" }));
    expect(field.getAttribute("aria-invalid")).toBe("true");
  });
});

describe("a failed submission", () => {
  it("keeps the modal open when onSubmit rejects, so the user can retry", async () => {
    const unreachable = new Error("app unreachable");
    const onSubmit = vi.fn().mockRejectedValueOnce(unreachable);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const onAction = (_: BlockAction, { views }: ActionContext) => views.open(nameModal());
    render(
      <BlockKitProvider onAction={onAction} onSubmit={onSubmit}>
        <Message blocks={[buttonBlock("open", "Open")] as never} />
      </BlockKitProvider>,
    );
    await clickAsync(screen.getByRole("button", { name: "Open" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Ada" } });

    await clickAsync(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("heading", { name: "Rename" })).toBeTruthy();
    // Nothing on the page says why, so the developer has to find it in the console.
    expect(logged.mock.calls).toEqual([[expect.stringContaining("onSubmit"), unreachable]]);
    logged.mockRestore();

    await clickAsync(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("heading", { name: "Rename" })).toBeNull();
  });
});

describe("Submit while onSubmit is still working", () => {
  // Each submission waits until the test answers it.
  function openModal(onClose?: () => void) {
    const answers: { resolve: (result?: SubmitResult) => void; reject: (error: Error) => void }[] =
      [];
    const onSubmit = vi.fn(
      () =>
        new Promise<SubmitResult>((resolve, reject) => {
          answers.push({ resolve, reject });
        }),
    );
    const onAction = (_: BlockAction, { views }: ActionContext) =>
      views.open({ ...nameModal(), notify_on_close: true });
    render(
      <BlockKitProvider onAction={onAction} onSubmit={onSubmit} onClose={onClose}>
        <Message blocks={[buttonBlock("open", "Open")] as never} />
      </BlockKitProvider>,
    );
    return { answers, onSubmit };
  }
  const press = (name: string) => clickAsync(screen.getByRole("button", { name }));

  it("sends one submission, whatever is pressed before the answer", async () => {
    const { answers, onSubmit } = openModal();
    await press("Open");
    const field = screen.getByRole("textbox");
    fireEvent.change(field, { target: { value: "Ada" } });

    await press("Save");
    await press("Save");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);

    await act(async () => answers[0]?.resolve());
    expect(screen.queryByRole("heading", { name: "Rename" })).toBeNull();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("submits again once the app answered with errors or failed", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { answers, onSubmit } = openModal();
    await press("Open");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Ada" } });

    await press("Save");
    await act(async () =>
      answers[0]?.resolve({ response_action: "errors", errors: { name: "Taken." } }),
    );
    expect(screen.getByText("Taken.")).toBeTruthy();

    await press("Save");
    expect(onSubmit).toHaveBeenCalledTimes(2);
    await act(async () => answers[1]?.reject(new Error("app unreachable")));

    await press("Save");
    expect(onSubmit).toHaveBeenCalledTimes(3);
    logged.mockRestore();
  });

  it.each(["Cancel", "Close"])("still closes with %s", async (name) => {
    const onClose = vi.fn();
    openModal(onClose);
    await press("Open");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Ada" } });

    await press("Save");
    await press(name);
    expect(screen.queryByRole("heading", { name: "Rename" })).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("submits a modal opened again while the closed one still waits", async () => {
    const { onSubmit } = openModal();
    for (const name of ["Ada", "Grace"]) {
      await clickAgainAsync(screen.getByRole("button", { name: "Open" }));
      fireEvent.change(screen.getByRole("textbox"), { target: { value: name } });
      await press("Save");
      await press("Cancel");
    }
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("submits the next view while the one before it still waits", async () => {
    const step = (title: string) => ({
      type: "modal" as const,
      callback_id: title,
      title: plain(title),
      submit: plain("Save"),
      blocks: [],
      // JSON.parse makes such a key; the modal draws a copy without it, a new one each time.
      private_metadata: JSON.parse('{"toString":1}'),
    });
    const sent: (string | undefined)[] = [];
    const answers: (() => void)[] = [];
    const onSubmit = (payload: ReturnType<typeof buildViewSubmissionPayload>) => {
      sent.push(payload.view.callback_id);
      return new Promise<undefined>((resolve) => answers.push(() => resolve(undefined)));
    };
    const tree = (title: string) => (
      <BlockKitProvider onSubmit={onSubmit}>
        <Modal view={step(title)} />
      </BlockKitProvider>
    );
    const { rerender } = render(tree("One"));
    await press("Save");
    // The same view in a new object is still the one that waits.
    rerender(tree("One"));
    await press("Save");
    expect(sent).toEqual(["One"]);

    rerender(tree("Two"));
    await press("Save");
    expect(sent).toEqual(["One", "Two"]);

    // The first answer doesn't let go of the second submission.
    await act(async () => answers[0]?.());
    await press("Save");
    expect(sent).toEqual(["One", "Two"]);
    await act(async () => answers[1]?.());
    await press("Save");
    expect(sent).toEqual(["One", "Two", "Two"]);
  });

  it("submits what the app updated the modal to while its handler still waits", async () => {
    const onSubmit = vi.fn((_: unknown, { views }: { views: ViewsApi }) => {
      views.update({ ...nameModal(), title: plain("Step two"), blocks: [] });
      return new Promise<undefined>(() => {});
    });
    const onAction = (_: BlockAction, { views }: ActionContext) =>
      views.open({ ...nameModal(), blocks: [] });
    render(
      <BlockKitProvider onAction={onAction} onSubmit={onSubmit}>
        <Message blocks={[buttonBlock("open", "Open")] as never} />
      </BlockKitProvider>,
    );
    await press("Open");
    await press("Save");
    expect(screen.getByRole("heading", { name: "Step two" })).toBeTruthy();
    await press("Save");
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("holds a modal you render yourself too, and lets it submit again after a plain handler", async () => {
    let answer = () => {};
    const onSubmit = vi
      .fn<() => SubmitResult | Promise<SubmitResult>>()
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answer = () => resolve(undefined);
        }),
      )
      .mockReturnValue(undefined);
    render(
      <BlockKitProvider onSubmit={onSubmit}>
        <Modal view={{ type: "modal", title: plain("Still"), submit: plain("Save"), blocks: [] }} />
      </BlockKitProvider>,
    );

    await press("Save");
    await press("Save");
    expect(onSubmit).toHaveBeenCalledTimes(1);

    await act(async () => answer());
    await press("Save");
    await press("Save");
    expect(onSubmit).toHaveBeenCalledTimes(3);
  });
});

describe("notify_on_close on a view opened through views", () => {
  it("doesn't report view_closed unless the view asked for it", async () => {
    const onClose = vi.fn();
    const onAction = (_: BlockAction, { views }: ActionContext) => views.open(nameModal());
    render(
      <BlockKitProvider onAction={onAction} onClose={onClose}>
        <Message blocks={[buttonBlock("open", "Open")] as never} />
      </BlockKitProvider>,
    );

    await clickAsync(screen.getByRole("button", { name: "Open" }));
    await clickAsync(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("heading", { name: "Rename" })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("focus_on_load", () => {
  const focusBlocks = [
    {
      type: "input",
      block_id: "first",
      label: plain("First"),
      element: { type: "plain_text_input", action_id: "a" },
    },
    {
      type: "input",
      block_id: "second",
      label: plain("Second"),
      element: { type: "plain_text_input", action_id: "b", focus_on_load: true },
    },
  ] as ViewLike["blocks"];

  it("focuses the marked element when a modal opens", async () => {
    await act(async () => {
      render(
        <BlockKitProvider>
          <Modal view={{ ...nameModal(), blocks: focusBlocks } as never} />
        </BlockKitProvider>,
      );
    });
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Second" }));
  });

  it("is ignored in a message, as in Slack", async () => {
    await act(async () => {
      render(<Message blocks={focusBlocks} />);
    });
    expect(document.activeElement).toBe(document.body);
  });

  it("focuses a select's control without opening its menu", async () => {
    const blocks = [
      {
        type: "input",
        label: plain("Priority"),
        element: {
          type: "static_select",
          action_id: "p",
          focus_on_load: true,
          options: [{ text: plain("High"), value: "high" }],
        },
      },
    ] as ViewLike["blocks"];
    await act(async () => {
      render(<Modal view={{ ...nameModal(), blocks } as never} />);
    });
    // A single static select is typed into, so its input takes the focus.
    expect(document.activeElement?.getAttribute("role")).toBe("combobox");
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

type StateJson = Record<string, Record<string, { value?: string }>>;
