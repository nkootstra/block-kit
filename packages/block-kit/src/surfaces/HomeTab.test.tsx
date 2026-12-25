import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { BlockKitProvider } from "../context";
import type { HomeTabView } from "./HomeTab";
import { HomeTab } from "./HomeTab";
import type { ModalView } from "./Modal";
import { View } from "./View";

afterEach(cleanup);

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../../../../fixtures/extra");

function loadView<T>(path: string): T {
  return JSON.parse(readFileSync(join(FIXTURES, `${path}.json`), "utf-8"));
}

describe("<HomeTab>", () => {
  it("renders a Home menu tab and the view's blocks", () => {
    const view = loadView<HomeTabView>("home/dashboard");
    render(
      <BlockKitProvider surface="home">
        <HomeTab view={view} />
      </BlockKitProvider>,
    );

    expect(screen.getByText("Home")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Your tickets" })).toBeTruthy();
  });

  // StrictMode runs the effects, their cleanup and the effects again, here after the field has the focus.
  it("goes back to its start when the focus leaves it, in StrictMode with focus_on_load too", async () => {
    const element = { type: "plain_text_input", action_id: "note", focus_on_load: true };
    const button = { type: "button", action_id: "go", text: { type: "plain_text", text: "Go" } };
    const blocks = [
      { type: "input", label: { type: "plain_text", text: "Note" }, element },
      { type: "actions", elements: [button] },
    ];
    const { container } = render(<HomeTab view={{ type: "home", blocks } as never} />, {
      wrapper: StrictMode,
    });
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
    const content = container.querySelector(".sbk-home__content")!;
    const go = screen.getByRole("button", { name: "Go" });
    act(() => go.focus());
    content.scrollLeft = 265;
    act(() => go.blur());
    await waitFor(() => expect(content.scrollLeft).toBe(0));
  });

  it("insets the blocks in their own wrapper, as Slack's App Home does", () => {
    const view = loadView<HomeTabView>("home/dashboard");
    render(
      <BlockKitProvider surface="home">
        <HomeTab view={view} />
      </BlockKitProvider>,
    );

    const heading = screen.getByRole("heading", { name: "Your tickets" });
    expect(heading.closest(".sbk-home__blocks")?.parentElement?.className).toBe(
      "sbk-home__content",
    );
  });
});

describe("<View>", () => {
  it("dispatches a home view to <HomeTab>", () => {
    const view = loadView<HomeTabView>("home/dashboard");
    render(
      <BlockKitProvider surface="home">
        <View view={view} />
      </BlockKitProvider>,
    );
    expect(document.querySelector(".sbk-home")).toBeTruthy();
  });

  it("dispatches a modal view to <Modal>", () => {
    const view = loadView<ModalView>("modal/rich-and-file");
    render(
      <BlockKitProvider surface="modal">
        <View view={view} />
      </BlockKitProvider>,
    );
    expect(document.querySelector(".sbk-modal")).toBeTruthy();
  });
});
