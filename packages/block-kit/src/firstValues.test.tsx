import { useLayoutEffect } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blockComponents } from "./blocks/index";
import {
  BlockKitProvider,
  type BlockKitProviderProps,
  useBlockKit,
  type ViewsApi,
} from "./context";
import { Message } from "./Message";
import { HomeTab } from "./surfaces/HomeTab";
import { Modal, type ModalView } from "./surfaces/Modal";
import type { BlockProps } from "./types";
import { VALIDATION_MESSAGES } from "./validation";

/**
 * A press in the first moment a surface is on the page: React has put it there and the page is still
 * busy, so the effects React runs later haven't run. Without `act`, which would run them first.
 */
let press: (() => void) | undefined;
let root: Root | undefined;
let host: HTMLElement;

/** A block of the app's own that keeps the page busy as its surface appears, or appears changed. */
function Moment({ block }: BlockProps<{ type: "moment"; at?: string }>) {
  useLayoutEffect(() => {
    // Longer than React's scheduler works in one go (5 ms), so what is left waits for another task.
    const end = performance.now() + 20;
    while (performance.now() < end);
    const pressed = press;
    press = undefined;
    if (pressed) queueMicrotask(pressed);
  }, [block.at]);
  return null;
}

const scope = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const acting = scope.IS_REACT_ACT_ENVIRONMENT;

beforeEach(() => {
  scope.IS_REACT_ACT_ENVIRONMENT = false;
  blockComponents.moment = Moment;
  host = document.body.appendChild(document.createElement("div"));
});
afterEach(async () => {
  root?.unmount();
  await idle();
  host.remove();
  press = undefined;
  delete blockComponents.moment;
  scope.IS_REACT_ACT_ENVIRONMENT = acting;
});

/** Hands the test the provider's `views`. */
function Views({ give }: { give: (views: ViewsApi) => void }) {
  give(useBlockKit().views);
  return null;
}

/** Lets React finish everything it has planned. */
async function idle() {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** Runs `change`, presses in the first moment after it shows, and waits for React to finish. */
async function pressAsItAppears(change: () => void, pressing: () => void) {
  const pressed = vi.fn(pressing);
  press = pressed;
  change();
  await vi.waitFor(() => expect(pressed).toHaveBeenCalledTimes(1));
  await idle();
}

const plain = (text: string) => ({ type: "plain_text", text });
const option = (value: string) => ({ text: plain(value), value });
const moment = (at = "first") => ({ type: "moment", at });
const input = (element: object, more: object = {}) => ({
  type: "input",
  block_id: "field",
  label: plain("Field"),
  element: { action_id: "value", ...element },
  ...more,
});
const modal = (...blocks: object[]) =>
  ({ type: "modal", title: plain("Form"), submit: plain("Send"), blocks }) as unknown as ModalView;
const name = (text?: string) => ({ type: "plain_text_input", initial_value: text });

const click = (label: string) => () => fireEvent.click(screen.getByRole("button", { name: label }));
const draw = (props: Omit<BlockKitProviderProps, "children">, surface: React.ReactNode) => () => {
  root = createRoot(host);
  root.render(<BlockKitProvider {...props}>{surface}</BlockKitProvider>);
};
/** The value of the field in the only payload `handler` got. */
const sent = (handler: ReturnType<typeof vi.fn>) => {
  expect(handler).toHaveBeenCalledTimes(1);
  const payload = handler.mock.calls[0]![0];
  return (payload.view?.state ?? payload.state).values.field?.value;
};

/** Elements that start with a value, and what `state.values` holds for it. */
const WITH_VALUE: [{ type: string; [field: string]: unknown }, object][] = [
  [name("Ada"), { value: "Ada" }],
  [{ type: "number_input", is_decimal_allowed: false, initial_value: "7" }, { value: "7" }],
  [{ type: "email_text_input", initial_value: "name@example.com" }, { value: "name@example.com" }],
  [
    { type: "url_text_input", initial_value: "https://example.com" },
    { value: "https://example.com" },
  ],
  [{ type: "datepicker", initial_date: "2026-01-02" }, { selected_date: "2026-01-02" }],
  [{ type: "timepicker", initial_time: "10:30" }, { selected_time: "10:30" }],
  [{ type: "datetimepicker", initial_date_time: 1767349800 }, { selected_date_time: 1767349800 }],
  [
    { type: "checkboxes", options: [option("a")], initial_options: [option("a")] },
    { selected_options: [{ value: "a" }] },
  ],
  [
    { type: "radio_buttons", options: [option("a")], initial_option: option("a") },
    { selected_option: { value: "a" } },
  ],
  [
    { type: "static_select", options: [option("a")], initial_option: option("a") },
    { selected_option: { value: "a" } },
  ],
  [
    { type: "multi_users_select", initial_users: ["U0123456789"] },
    { selected_users: ["U0123456789"] },
  ],
  [
    {
      type: "rich_text_input",
      initial_value: {
        type: "rich_text",
        elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "Ada" }] }],
      },
    },
    { rich_text_value: { type: "rich_text" } },
  ],
];

describe("Submit as a modal appears", () => {
  it.each([
    ...WITH_VALUE,
    [{ type: "file_input" }, { files: [] }],
    [{ type: "plain_text_input" }, { value: null }],
  ] as const)("sends the first value of an optional field: %j", async (element, value) => {
    const onSubmit = vi.fn();
    const view = modal(input(element, { optional: true }), moment());
    await pressAsItAppears(draw({ onSubmit }, <Modal view={view} />), click("Send"));
    expect(sent(onSubmit)).toMatchObject({ type: element.type, ...value });
  });

  it("sends a required field that starts with a value, without an error", async () => {
    const onSubmit = vi.fn();
    const view = modal(input(name("Ada")), moment());
    await pressAsItAppears(draw({ onSubmit }, <Modal view={view} />), click("Send"));
    expect(sent(onSubmit)).toMatchObject({ value: "Ada" });
    expect(screen.queryByText(VALIDATION_MESSAGES.required)).toBeNull();
  });

  it("keeps the error of a required field that is empty", async () => {
    const onSubmit = vi.fn();
    const view = modal(input(name()), moment());
    await pressAsItAppears(draw({ onSubmit }, <Modal view={view} />), click("Send"));
    expect(screen.getByText(VALIDATION_MESSAGES.required)).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("sends the first values from a page the server rendered", async () => {
    const onSubmit = vi.fn();
    const page = (
      <BlockKitProvider onSubmit={onSubmit}>
        <Modal view={modal(input(name("Ada"), { optional: true }), moment())} />
      </BlockKitProvider>
    );
    host.innerHTML = renderToString(page);
    await pressAsItAppears(() => {
      root = hydrateRoot(host, page);
    }, click("Send"));
    expect(sent(onSubmit)).toMatchObject({ value: "Ada" });
  });

  it("sends the first values of a view that is opened, and of one pushed onto it", async () => {
    const onSubmit = vi.fn(() => ({
      response_action: "push" as const,
      view: modal(input(name("Grace"), { optional: true }), moment()),
    }));
    let views!: ViewsApi;
    draw({ onSubmit }, <Views give={(given) => (views = given)} />)();
    await idle();
    const open = () => void views.open(modal(input(name("Ada"), { optional: true }), moment()));
    await pressAsItAppears(open, click("Send"));
    expect(sent(onSubmit)).toMatchObject({ value: "Ada" });

    onSubmit.mockClear();
    // The first press was answered with a push. Closing it and pressing again shows a new one.
    fireEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1)!);
    await idle();
    await pressAsItAppears(click("Send"), () => {
      onSubmit.mockClear();
      click("Send")();
    });
    expect(sent(onSubmit)).toMatchObject({ value: "Grace" });
  });

  it.each([
    ["a field the update adds", [], [input(name("Ada"), { optional: true })], { value: "Ada" }],
    [
      "a field the update makes another type",
      [input(name("Before"), { optional: true })],
      [input({ type: "datepicker" }, { optional: true })],
      { type: "datepicker", selected_date: null },
    ],
  ])("sends the first value of %s", async (_, before, blocks, value) => {
    const onSubmit = vi.fn();
    let views!: ViewsApi;
    draw(
      { onSubmit },
      <>
        <Modal view={modal(...before, moment())} />
        <Views give={(given) => (views = given)} />
      </>,
    )();
    await idle();
    const update = () => views.update(modal(...blocks, moment("updated")));
    await pressAsItAppears(update, click("Send"));
    expect(sent(onSubmit)).toMatchObject(value);
  });

  it("reports the first values when it is closed", async () => {
    const onClose = vi.fn();
    const view = modal(input(name("Ada"), { optional: true }), moment());
    await pressAsItAppears(draw({ onClose }, <Modal view={view} />), () =>
      fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!),
    );
    expect(sent(onClose)).toMatchObject({ value: "Ada" });
  });
});

describe("an action as its surface appears", () => {
  // Enter in a field of its own sends it.
  const sender = input({ type: "plain_text_input", action_id: "typed" }, { dispatch_action: true });
  const withSender = (block: object) => [{ ...sender, block_id: "typed" }, block, moment()];
  const enter = () => fireEvent.keyDown(within(host).getAllByRole("textbox")[0]!, { key: "Enter" });

  it.each(WITH_VALUE)("carries the first value in a message: %j", async (element, value) => {
    const onPayload = vi.fn();
    const onAction = vi.fn();
    const message = <Message blocks={withSender(input(element)) as never} ts="1700000000.000100" />;
    await pressAsItAppears(draw({ onPayload, onAction }, message), enter);
    expect(sent(onPayload)).toMatchObject({ type: element.type, ...value });
    expect(onAction.mock.calls[0]![1].state.field.value).toMatchObject(value);
  });

  it.each([
    ["modal", (blocks: object[]) => <Modal view={modal(...blocks)} />],
    ["Home tab", (blocks: object[]) => <HomeTab view={{ type: "home", blocks } as never} />],
  ])("carries every input of a %s, an empty one too", async (_, surface) => {
    const onPayload = vi.fn();
    const drawn = surface(withSender(input({ type: "plain_text_input" })));
    await pressAsItAppears(draw({ onPayload }, drawn), enter);
    expect(sent(onPayload)).toEqual({ type: "plain_text_input", value: null });
  });
});

// Until then a list opened by a click looks like one opened by the keyboard: gray, with an Enter key,
// and the first arrow key stays on its row.
it("opens a select clicked as it appears on the highlight of a click", async () => {
  const options = [option("Alpha"), option("Bravo")];
  const select = { type: "static_select", action_id: "pick", options };
  const blocks = [{ type: "actions", elements: [select] }, moment()];
  const field = () => within(host).getByRole("combobox");
  const active = () => document.querySelector("[data-active]")?.textContent;
  await pressAsItAppears(
    draw({}, <Message blocks={blocks as never} ts="1700000000.000100" />),
    () => fireEvent.click(field()),
  );
  expect(active()).toBe("Alpha");
  fireEvent.keyDown(field(), { key: "ArrowDown" });
  await idle();
  expect(active()).toBe("Bravo");
});

it.each([
  ["Submit", "onSubmit", "Send", 0],
  ["the X", "onClose", "Close", 0],
  ["the footer's Close", "onClose", "Close", 1],
] as const)(
  "%s sends a value set just before, not the one that is drawn",
  async (_, prop, label, nth) => {
    const handler = vi.fn();
    let set = () => {};
    blockComponents.rating = function Rating({ blockId }: BlockProps<{ type: "rating" }>) {
      const { setValue } = useBlockKit();
      set = () => setValue(blockId, "value", { type: "rating", value: "5" });
      return null;
    };
    draw({ [prop]: handler }, <Modal view={modal({ type: "rating", block_id: "field" })} />)();
    await idle();
    set();
    fireEvent.click(screen.getAllByRole("button", { name: label })[nth]!);
    await idle();
    delete blockComponents.rating;
    expect(sent(handler)).toEqual({ type: "rating", value: "5" });
  },
);
