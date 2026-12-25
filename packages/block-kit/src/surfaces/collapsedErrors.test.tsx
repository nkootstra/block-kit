import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "../context";
import { clickAsync } from "../elements/test-utils";
import { Modal, type ModalView } from "./Modal";

afterEach(cleanup);

const REQUIRED = "Please complete this required field.";

const input = (block_id: string, label: string, fields: object = {}) => ({
  type: "input",
  block_id,
  label: { type: "plain_text", text: label },
  element: { type: "plain_text_input", action_id: "text" },
  ...fields,
});
const collapsed = (title: string, ...child_blocks: object[]) => ({
  type: "container",
  title: { type: "plain_text", text: title },
  is_collapsible: true,
  default_collapsed: true,
  child_blocks,
});
const modal = (...blocks: object[]) =>
  ({ type: "modal", submit: { type: "plain_text", text: "Save" }, blocks }) as ModalView;

const save = () => clickAsync(screen.getByRole("button", { name: "Save" }));
const header = (title: string) => screen.getByRole("button", { name: title });
const isOpen = (title: string) => header(title).getAttribute("aria-expanded") === "true";
/** The field can be reached: it's on the page, and nothing around it is inert. */
const isReachable = (label: string) =>
  screen.queryByRole("textbox", { name: label })?.closest("[inert]") === null;

describe("an error in a collapsed container", () => {
  it("opens the container, and the containers around it", async () => {
    render(
      <BlockKitProvider>
        <Modal view={modal(collapsed("Outer", collapsed("Inner", input("name", "Name"))))} />
      </BlockKitProvider>,
    );
    await save();
    expect(isOpen("Outer")).toBe(true);
    expect(isOpen("Inner")).toBe(true);
    expect(screen.getByText(REQUIRED)).toBeTruthy();
    expect(isReachable("Name")).toBe(true);
  });

  it.each([
    ["a layout", (block: object) => ({ type: "layout", rows: [{ items: [{ block }] }] })],
    ["a callout", (block: object) => ({ type: "callout", child_blocks: [block] })],
    ["a condition", (block: object) => ({ type: "condition", cases: [], default: [block] })],
  ])("opens the container when the field is in %s in it", async (_, hold) => {
    const { block_id: _id, ...unnamed } = input("", "Name");
    render(
      <BlockKitProvider>
        <Modal view={modal(collapsed("Details", hold(unnamed)))} />
      </BlockKitProvider>,
    );
    await save();
    expect(isOpen("Details")).toBe(true);
    expect(screen.getByText(REQUIRED)).toBeTruthy();
  });

  it("leaves a container without an error collapsed", async () => {
    render(
      <BlockKitProvider>
        <Modal
          view={modal(
            input("name", "Name"),
            collapsed("Extra", input("note", "Note", { optional: true })),
          )}
        />
      </BlockKitProvider>,
    );
    await save();
    expect(screen.getByText(REQUIRED)).toBeTruthy();
    expect(isOpen("Extra")).toBe(false);
  });

  it("submits the value a field in a collapsed container starts with", async () => {
    const onSubmit = vi.fn();
    const name = input("name", "Name", {
      element: { type: "plain_text_input", action_id: "text", initial_value: "Ada" },
    });
    render(
      <BlockKitProvider onSubmit={onSubmit}>
        <Modal view={modal(collapsed("Outer", collapsed("Inner", name)))} />
      </BlockKitProvider>,
    );
    expect(screen.queryByRole("textbox")).toBeNull();
    await save();
    expect(onSubmit.mock.calls[0]?.[0].view.state.values).toEqual({
      name: { text: { type: "plain_text_input", value: "Ada" } },
    });
  });

  it.each([
    ["a section", (element: object) => ({ type: "section", accessory: element })],
    ["an actions block", (element: object) => ({ type: "actions", elements: [element] })],
  ])("submits the option a select in %s of a collapsed container starts with", async (_, hold) => {
    const high = { text: { type: "plain_text", text: "High" }, value: "high" };
    const select = {
      type: "static_select",
      action_id: "level",
      options: [high],
      initial_option: high,
    };
    const block = {
      block_id: "priority",
      text: { type: "mrkdwn", text: "Priority" },
      ...hold(select),
    };
    const onSubmit = vi.fn();
    render(
      <BlockKitProvider onSubmit={onSubmit}>
        <Modal view={modal(collapsed("Details", block))} />
      </BlockKitProvider>,
    );
    expect(isOpen("Details")).toBe(false);
    await save();
    expect(onSubmit.mock.calls[0]?.[0].view.state.values).toMatchObject({
      priority: { level: { type: "static_select", selected_option: { value: "high" } } },
    });
  });

  it("lets the person close the container again, until the next Submit", async () => {
    render(
      <BlockKitProvider>
        <Modal view={modal(input("title", "Title"), collapsed("Details", input("name", "Name")))} />
      </BlockKitProvider>,
    );
    await save();
    fireEvent.click(header("Details"));
    expect(isOpen("Details")).toBe(false);
    // Filling in another field takes that field's error away, and keeps this one.
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Plan" } });
    expect(isOpen("Details")).toBe(false);

    await save();
    expect(isOpen("Details")).toBe(true);
    expect(screen.getAllByText(REQUIRED)).toHaveLength(1);
    expect(isReachable("Name")).toBe(true);
  });

  it("opens the container for each answer of the app with an error in it", async () => {
    render(
      <BlockKitProvider
        onSubmit={() => ({ response_action: "errors", errors: { name: "That name is taken." } })}
      >
        <Modal
          view={modal(
            collapsed("Outer", collapsed("Inner", input("name", "Name", { optional: true }))),
          )}
        />
      </BlockKitProvider>,
    );
    await save();
    expect(isOpen("Inner")).toBe(true);
    expect(screen.getByText("That name is taken.")).toBeTruthy();

    fireEvent.click(header("Inner"));
    fireEvent.click(header("Outer"));
    expect(isOpen("Outer")).toBe(false);
    await save();
    expect(isOpen("Outer")).toBe(true);
    expect(isOpen("Inner")).toBe(true);
    expect(screen.getByText("That name is taken.")).toBeTruthy();
  });

  it("starts open for an error of the provider, and stays closed once the person closes it", () => {
    const view = modal(collapsed("Details", input("name", "Name")));
    const ui = () => (
      <BlockKitProvider errors={{ name: "That name is taken." }}>
        <Modal view={view} />
      </BlockKitProvider>
    );
    const { rerender } = render(ui());
    expect(screen.getByText("That name is taken.")).toBeTruthy();
    fireEvent.click(header("Details"));
    rerender(ui());
    expect(isOpen("Details")).toBe(false);
  });
});
