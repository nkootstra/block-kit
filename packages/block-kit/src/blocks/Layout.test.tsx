import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Blocks } from "../Blocks";
import { BlockKitProvider } from "../context";
import { clickAsync } from "../elements/test-utils";

afterEach(cleanup);

const section = (text: string) => ({ type: "section", text: { type: "mrkdwn", text } });
const button = (action_id: string, text: string) => ({
  type: "actions",
  elements: [{ type: "button", action_id, text: { type: "plain_text", text } }],
});
const show = (layout: object) =>
  render(<Blocks blocks={[{ type: "layout", ...layout }] as never} />);

describe("a layout block", () => {
  it("draws the blocks of its rows in reading order", () => {
    const { container } = show({
      label: "Release",
      rows: [
        { items: [{ block: section("One") }, { block: section("Two") }] },
        { items: [{ block: section("Three") }] },
      ],
    });
    expect(container.textContent).toBe("OneTwoThree");
  });

  it("shows its label when is_label_visible is true, and is named by it", () => {
    show({ label: "Release summary", is_label_visible: true, rows: [] });
    expect(screen.getByText("Release summary")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Release summary" })).toBeTruthy();
  });

  it("is named by a label it doesn't show", () => {
    show({ label: "Release summary", rows: [] });
    expect(screen.queryByText("Release summary")).toBeNull();
    expect(screen.getByRole("group", { name: "Release summary" })).toBeTruthy();
  });

  it("draws an image in a view as a message does, with the caret that hides it", () => {
    const image = {
      type: "image",
      image_url: "https://example.com/a.png",
      alt_text: "A beagle",
      title: { type: "plain_text", text: "Beagle" },
    };
    render(
      <BlockKitProvider surface="home">
        <Blocks
          blocks={
            [{ type: "layout", label: "Pets", rows: [{ items: [{ block: image }] }] }] as never
          }
        />
      </BlockKitProvider>,
    );
    expect(screen.getByRole("button", { name: "Image preview" })).toBeTruthy();
  });

  it("doesn't draw its fallback", () => {
    show({
      label: "Release",
      rows: [{ items: [{ block: section("In the grid") }] }],
      fallback: [section("Instead of the grid")],
    });
    expect(screen.getByText("In the grid")).toBeTruthy();
    expect(screen.queryByText("Instead of the grid")).toBeNull();
  });

  it("gives blocks without a block_id in two rows an ID of their own", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Blocks
          blocks={
            [
              {
                type: "layout",
                block_id: "grid",
                label: "Buttons",
                rows: [
                  { items: [{ block: button("press", "First") }] },
                  { items: [{ block: button("press", "Second") }] },
                ],
              },
            ] as never
          }
        />
      </BlockKitProvider>,
    );
    await clickAsync(screen.getByRole("button", { name: "First" }));
    await clickAsync(screen.getByRole("button", { name: "Second" }));
    expect(onAction.mock.calls.map(([action]) => action.block_id)).toEqual(["grid-0", "grid-1"]);
  });

  it("draws what it can of a payload with missing or unknown fields", () => {
    const { container } = show({
      grid_lines: "dotted",
      rows: [
        null,
        {},
        { items: "x" },
        { items: [null, {}, { block: "x" }] },
        { items: [{ width: "huge", horizontal_alignment: 3, block: section("Still here") }] },
        { items: [{ block: { type: "constructor" } }] },
      ],
    });
    expect(container.textContent).toContain("Still here");
  });
});
