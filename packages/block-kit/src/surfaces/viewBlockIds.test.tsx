import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { type ActionContext, BlockKitProvider, type StateValues } from "../context";
import { clickAgainAsync, clickAsync } from "../elements/test-utils";
import { Message } from "../Message";
import type { ViewLike } from "../payloads";
import { VALIDATION_MESSAGES } from "../validation";
import { HomeTab, type HomeTabView } from "./HomeTab";
import { Modal, type ModalView } from "./Modal";

afterEach(cleanup);

type Blocks = ViewLike["blocks"];

const plain = (text: string) => ({ type: "plain_text" as const, text });

/** An input without a block_id. All of them share an action_id, as rows an app repeats do. */
const input = (label: string) => ({
  type: "input",
  label: plain(label),
  element: { type: "plain_text_input", action_id: "name", placeholder: plain(label) },
});
const button = {
  type: "actions",
  block_id: "buttons",
  elements: [{ type: "button", action_id: "change", text: plain("Change") }],
};

const viewOf = (blocks: unknown[], type = "modal") =>
  ({ type, title: plain("People"), submit: plain("Save"), blocks: blocks as Blocks }) as ViewLike;
const people = () => viewOf([input("First"), input("Second"), button]);

const field = (label: string) => screen.getByPlaceholderText(label) as HTMLInputElement;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const change = () => clickAgainAsync(screen.getByRole("button", { name: "Change" }));

/** What the last submission says each input holds, looked up through its block, by label. */
async function submitted(payloads: { view: { blocks: unknown; state: { values: unknown } } }[]) {
  await clickAsync(screen.getByRole("button", { name: "Save" }));
  const { view } = payloads.at(-1)!;
  const values = view.state.values as StateValues;
  return Object.fromEntries(
    (view.blocks as { type: string; block_id: string; label: { text: string } }[])
      .filter((block) => block.type === "input")
      .map((block) => [block.label.text, values[block.block_id]?.name?.value]),
  );
}

/** Opens `view` in a modal whose button sends `edit` of the payload's own blocks back. */
async function openPeople(edit: (blocks: unknown[]) => unknown[]) {
  const payloads: never[] = [];
  render(
    <BlockKitProvider
      onAction={(action, { views }: ActionContext) => {
        if (action.action_id === "open") views.open(people());
      }}
      onPayload={(payload, { views }) => {
        if ("view" in payload && payload.view) views.update(viewOf(edit(payload.view.blocks)));
      }}
      onSubmit={(payload) => {
        payloads.push(payload as never);
        return { response_action: "errors", errors: {} };
      }}
    >
      <Message
        blocks={[
          {
            type: "actions",
            elements: [{ type: "button", action_id: "open", text: plain("Open") }],
          },
        ]}
      />
    </BlockKitProvider>,
  );
  await clickAsync(screen.getByRole("button", { name: "Open" }));
  type("First", "Ada");
  type("Second", "Grace");
  return payloads;
}

describe("an app that sends the payload's blocks back in views.update", () => {
  it("keeps what is typed on screen", async () => {
    const payloads = await openPeople((blocks) => blocks);
    const before = field("First");
    await change();
    expect(field("First")).toBe(before);
    expect([field("First").value, field("Second").value]).toEqual(["Ada", "Grace"]);
    expect(await submitted(payloads)).toEqual({ First: "Ada", Second: "Grace" });
  });

  it("starts a new block on top empty, with a value of its own", async () => {
    const payloads = await openPeople((blocks) => [input("New"), ...blocks]);
    await change();
    expect([field("New"), field("First"), field("Second")].map((f) => f.value)).toEqual([
      "",
      "Ada",
      "Grace",
    ]);
    type("New", "Edsger");
    expect(field("First").value).toBe("Ada");
    expect(await submitted(payloads)).toEqual({ New: "Edsger", First: "Ada", Second: "Grace" });
  });

  it("starts a new block empty in the place of a removed one", async () => {
    const payloads = await openPeople(([, ...rest]) => [input("New"), ...rest]);
    await change();
    expect([field("New").value, field("Second").value]).toEqual(["", "Grace"]);
    type("New", "Edsger");
    expect(await submitted(payloads)).toEqual({ New: "Edsger", Second: "Grace" });
  });

  it("keeps a block added by one update through the next", async () => {
    let round = 0;
    await openPeople((blocks) => [input(`New ${++round}`), ...blocks]);
    await change();
    type("New 1", "Edsger");
    await change();
    expect([field("New 2").value, field("New 1").value]).toEqual(["", "Edsger"]);
  });
});

describe("number inputs without a block_id", () => {
  const number = (label: string) => {
    const block = input(label);
    return { ...block, optional: true, element: { ...block.element, type: "number_input" } };
  };

  it("keep their number, and take over a text input's, through views.update", async () => {
    const payloads = await openPeople((blocks) => [
      number("New"),
      ...blocks.map((block) => {
        const { type: kind, element } = block as ReturnType<typeof input>;
        if (kind !== "input") return block;
        return { ...(block as object), element: { ...element, type: "number_input" } };
      }),
    ]);
    type("First", "5.");
    type("Second", "7");
    await change();
    type("New", "3");
    await change();
    // Every update adds an empty one on top.
    expect(screen.getAllByRole<HTMLInputElement>("spinbutton").map((f) => f.value)).toEqual([
      "",
      "3",
      "",
      "7",
    ]);
    // "First" is required and "5." is no number, so it has to be filled in before it is sent.
    type("First", "4");
    expect(await submitted(payloads)).toMatchObject({ First: "4", Second: "7" });
  });

  it("show the error of text that is no number at their own block", async () => {
    render(
      <BlockKitProvider>
        <Modal view={viewOf([number("First"), number("Second")]) as ModalView} />
      </BlockKitProvider>,
    );
    Object.defineProperty(field("Second"), "validity", { value: { badInput: true } });
    await clickAsync(screen.getByRole("button", { name: "Save" }));
    const error = screen.getByText(VALIDATION_MESSAGES.number);
    expect(error.closest("[data-block-id]")?.contains(field("Second"))).toBe(true);
  });
});

describe("blocks without a block_id outside the modal stack", () => {
  const surfaces = {
    "a standalone modal": (view: ViewLike) => <Modal view={view as ModalView} />,
    "a Home tab": (view: ViewLike) => <HomeTab view={{ ...view, type: "home" } as HomeTabView} />,
  };
  for (const [name, surface] of Object.entries(surfaces)) {
    it(`keep their values in ${name} the app updates`, async () => {
      render(
        <BlockKitProvider
          onPayload={(payload, { views }) => {
            if (!("view" in payload) || !payload.view) return;
            const { type: kind, blocks } = payload.view;
            views.update(viewOf([input("New"), ...(blocks as unknown[])], kind));
          }}
        >
          {surface(people())}
        </BlockKitProvider>,
      );
      type("First", "Ada");
      await change();
      expect([field("New").value, field("First").value]).toEqual(["", "Ada"]);
    });
  }

  it("keep their values when the host passes the payload's blocks as its view", async () => {
    let rerender = () => {};
    function Host() {
      const [view, setView] = useState(people());
      const [, setCount] = useState(0);
      rerender = () => act(() => setCount((n) => n + 1));
      return (
        <BlockKitProvider
          onPayload={(payload) => {
            if ("view" in payload && payload.view)
              setView(viewOf([input("New"), ...(payload.view.blocks as unknown[])]));
          }}
        >
          {/* A new object each time, as a host that builds its view while rendering passes. */}
          <Modal view={structuredClone(view) as ModalView} />
        </BlockKitProvider>
      );
    }
    render(<Host />);
    type("First", "Ada");
    await change();
    type("New", "Edsger");
    rerender();
    expect([field("New").value, field("First").value]).toEqual(["Edsger", "Ada"]);
  });

  it("keep their values when the host changes another block", () => {
    const view = (label: string) => (
      <BlockKitProvider>
        <Modal view={viewOf([input("First"), input(label)]) as ModalView} />
      </BlockKitProvider>
    );
    const { rerender } = render(view("Second"));
    type("First", "Ada");
    rerender(view("Last"));
    expect(field("First").value).toBe("Ada");
  });
});
