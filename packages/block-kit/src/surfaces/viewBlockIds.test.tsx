import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { type ActionContext, BlockKitProvider, type StateValues } from "../context";
import { clickAsync } from "../elements/test-utils";
import { Message } from "../Message";
import type { ViewLike } from "../payloads";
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
const change = () => clickAsync(screen.getByRole("button", { name: "Change" }));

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
