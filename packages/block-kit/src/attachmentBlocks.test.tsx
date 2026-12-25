import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Message, type SlackMessageLike } from "./Message";

afterEach(cleanup);

const button = (name: string) => ({
  type: "actions",
  elements: [{ type: "button", action_id: name, text: { type: "plain_text", text: name } }],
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
