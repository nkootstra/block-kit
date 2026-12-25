import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "./context";
import { Message, type SlackMessageLike } from "./Message";

afterEach(cleanup);

const plain = (text: string) => ({ type: "plain_text", text });
const option = (text: string) => ({ text: plain(text), value: text });
const button = (name: string) => ({
  type: "actions",
  elements: [{ type: "button", action_id: name, text: plain(name) }],
});
const names = (count: number) => Array.from({ length: count }, (_, i) => `Button ${i + 1}`);
const message = (blocks: unknown[]) => (
  <Message
    ts={43_200}
    timeZone="UTC"
    message={{ attachments: [{ blocks }] } as unknown as SlackMessageLike}
  />
);
/** The buttons a reader can reach, by name: a hidden block's aren't among them. */
const reachable = () => screen.getAllByRole("button").map((el) => el.textContent);

describe("an attachment with more than five blocks", () => {
  it("shows five, and all of them after a press on Show more", () => {
    render(message(names(8).map(button)));
    expect(reachable()).toEqual([...names(5), "Show more"]);

    const more = screen.getByRole("button", { name: "Show more" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    more.focus();
    fireEvent.click(more);
    expect(reachable()).toEqual([...names(8), "Show less"]);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(more);

    fireEvent.click(more);
    expect(reachable()).toEqual([...names(5), "Show more"]);
    expect(document.activeElement).toBe(more);
  });

  it("counts a divider as a block", () => {
    const [first, second, ...rest] = names(5).map(button);
    render(message([first, { type: "divider" }, second, ...rest]));
    expect(reachable()).toEqual([...names(4), "Show more"]);
  });

  it("shows five blocks without a button", () => {
    render(message(names(5).map(button)));
    expect(reachable()).toEqual(names(5));
  });

  it.each([
    [
      "an overflow menu",
      { type: "overflow", action_id: "o", options: [option("Archive")] },
      "More options",
    ],
    [
      "a select",
      {
        type: "static_select",
        action_id: "s",
        placeholder: plain("Pick one"),
        options: [option("Archive")],
      },
      "Pick one",
    ],
  ])("closes %s when an update hides its block", (_, element, name) => {
    const last = { type: "actions", block_id: "last", elements: [element] };
    const four = names(4).map((text) => ({ ...button(text), block_id: text }));
    const { rerender } = render(message([...four, last]));
    fireEvent.click(screen.getByLabelText(name));
    expect(document.body.textContent).toContain("Archive");

    rerender(message([{ type: "divider", block_id: "new" }, ...four, last]));
    expect(document.body.textContent).not.toContain("Archive");

    // It stays closed when its block is back in view.
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(document.body.textContent).not.toContain("Archive");
  });

  it("closes the profile card of a mention when an update hides its block", () => {
    const four = names(4).map((text) => ({ ...button(text), block_id: text }));
    const last = {
      type: "section",
      block_id: "last",
      text: { type: "mrkdwn", text: "Ask <@U0123456789>" },
    };
    const withNames = (blocks: unknown[]) => (
      <BlockKitProvider resolvers={{ user: () => "Ada Lovelace" }}>
        {message(blocks)}
      </BlockKitProvider>
    );
    const { rerender } = render(withNames([...four, last]));
    fireEvent.click(screen.getByRole("button", { name: "@Ada Lovelace" }));
    screen.getByRole("dialog", { name: "Ada Lovelace" });

    rerender(withNames([{ type: "divider", block_id: "new" }, ...four, last]));
    expect(screen.queryByRole("dialog")).toBeNull();

    // It stays closed when its block is back in view.
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the dialog of a multi-select working when an update hides its block", () => {
    const four = names(4).map((text) => ({ ...button(text), block_id: text }));
    const last = {
      type: "section",
      block_id: "last",
      text: plain("Pick some"),
      accessory: {
        type: "multi_static_select",
        action_id: "m",
        placeholder: plain("Pick some"),
        options: [option("Archive")],
      },
    };
    const { rerender } = render(message([...four, last]));
    fireEvent.click(document.querySelector(".sbk-select__control")!);
    screen.getByRole("dialog");

    rerender(message([{ type: "divider", block_id: "new" }, ...four, last]));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: "Archive" }));
    expect(screen.getByRole("button", { name: "Remove Archive" })).toBeTruthy();
  });

  it("leaves the blocks of the message itself alone", () => {
    render(<Message ts={43_200} timeZone="UTC" blocks={names(8).map(button) as never} />);
    expect(reachable()).toEqual(names(8));
  });

  it("holds every block in a server's HTML, and hydrates without an error", async () => {
    const element = message(names(8).map(button));
    const host = document.createElement("div");
    host.innerHTML = renderToString(element);
    expect(host.textContent).toContain("Button 8");
    expect(host.textContent).toContain("Show more");
    const reported = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = await act(async () =>
      hydrateRoot(host, element, { onRecoverableError: (error) => console.error(error) }),
    );
    expect(reported).not.toHaveBeenCalled();
    reported.mockRestore();
    act(() => root.unmount());
  });
});
