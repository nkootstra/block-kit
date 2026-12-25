import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "../context";
import { clickAsync } from "../elements/test-utils";
import { View } from "../surfaces/View";
import { AuthProvider } from "./AuthProvider";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const text = (value: string) => ({ type: "plain_text", text: value });
const tracker = {
  type: "auth_provider",
  value: "tracker",
  name: text("Example Tracker"),
  description: text("See your tickets in Slack."),
};

function renderBlock(fields: Record<string, unknown>) {
  const onAction = vi.fn();
  const opened = vi.spyOn(window, "open").mockImplementation(() => null);
  const { container } = render(
    <BlockKitProvider onAction={onAction}>
      <AuthProvider block={{ ...tracker, ...fields } as never} blockId="b1" index={0} />
    </BlockKitProvider>,
  );
  return { onAction, opened, container };
}

describe("<AuthProvider>", () => {
  it("shows the description and Connect for an account that isn't connected", () => {
    renderBlock({ is_connected: false, connected_identity: text("name@example.com") });
    const group = screen.getByRole("group", { name: "Example Tracker connection" });
    expect(group.textContent).toBe("Example TrackerSee your tickets in Slack.Connect");
    const description = document.getElementById(group.getAttribute("aria-describedby")!);
    expect(description?.textContent).toBe("See your tickets in Slack.");
  });

  // Slack documents both fields, but draws neither (extra/home/auth-provider).
  it("shows Connected and Disconnect, without the identity and context, for a connected one", () => {
    renderBlock({
      is_connected: true,
      connected_identity: text("name@example.com"),
      connected_context: text("Example workspace"),
    });
    const group = screen.getByRole("group", { name: "Example Tracker connection Connected" });
    expect(group.textContent).toBe("Example TrackerConnectedDisconnect");
    expect(screen.getByRole("button", { name: "Disconnect Example Tracker" })).toBeTruthy();
  });

  it("sends Slack's action for Connect, and opens auth_url", async () => {
    const { onAction, opened } = renderBlock({ auth_url: "https://example.com/connect" });
    await clickAsync(screen.getByRole("button", { name: "Connect" }));
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "button",
        action_id: "auth_provider_connect",
        block_id: "b1",
        value: "tracker",
      }),
      expect.anything(),
    );
    expect(opened.mock.calls).toEqual([
      ["https://example.com/connect", "_blank", "noopener,noreferrer"],
    ]);
  });

  it("sends Slack's action for Disconnect, and opens disconnect_url", async () => {
    const { onAction, opened } = renderBlock({
      is_connected: true,
      auth_url: "https://example.com/connect",
      disconnect_url: "https://example.com/disconnect",
    });
    await clickAsync(screen.getByRole("button", { name: "Disconnect Example Tracker" }));
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ action_id: "auth_provider_disconnect", value: "tracker" }),
      expect.anything(),
    );
    expect(opened.mock.calls).toEqual([
      ["https://example.com/disconnect", "_blank", "noopener,noreferrer"],
    ]);
  });

  it("doesn't open an unsafe auth_url", async () => {
    const { onAction, opened } = renderBlock({ auth_url: "javascript:alert(1)" });
    await clickAsync(screen.getByRole("button", { name: "Connect" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(opened).not.toHaveBeenCalled();
  });

  const accessory = {
    type: "overflow",
    action_id: "manage",
    options: ["switch", "auth_provider_disconnect", "usage", "scopes", "help", "about"].map(
      (value) => ({ text: text(`Own ${value}`), value }),
    ),
  };

  it("puts Disconnect in front of four of the accessory's options once connected", async () => {
    const { onAction, opened } = renderBlock({
      is_connected: true,
      disconnect_url: "https://example.com/disconnect",
      accessory,
    });
    expect(screen.queryByRole("button", { name: /Disconnect/ })).toBeNull();
    // Named after the provider (extra/home/auth-provider-details@menu-open).
    fireEvent.click(screen.getByRole("button", { name: "More options for Example Tracker" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Disconnect",
      "Own switch",
      "Own usage",
      "Own scopes",
      "Own help",
    ]);
    await clickAsync(screen.getByText("Disconnect"));
    const action = onAction.mock.calls[0]![0];
    expect([action.action_id, action.selected_option.value, action.value]).toEqual([
      "manage",
      "auth_provider_disconnect",
      undefined,
    ]);
    expect(opened.mock.calls[0]![0]).toBe("https://example.com/disconnect");
  });

  it("shows Connect, not the accessory, while the account isn't connected", () => {
    renderBlock({ is_connected: false, accessory });
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Connect"]);
  });

  it.each(["home", "modal"])("falls back to the app's icon in a %s view", (type) => {
    const blocks = [tracker, { ...tracker, icon_url: "https://example.com/tracker.png" }];
    render(
      <View
        view={{ type, title: text("Accounts"), blocks } as never}
        icon="https://example.com/app.png"
      />,
    );
    const icons = screen
      .getAllByRole("group", { name: "Example Tracker connection" })
      .map((group) => group.querySelector("img")?.getAttribute("src"));
    expect(icons).toEqual(["https://example.com/app.png", "https://example.com/tracker.png"]);
  });

  it("draws no image without any icon, or with an unsafe one", () => {
    const { container } = renderBlock({ icon_url: "javascript:alert(1)" });
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows the empty slot for an icon that fails to load", () => {
    const { container } = renderBlock({ icon_url: "https://example.com/gone.png" });
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector(".sbk-auth-provider__icon")?.childNodes.length).toBe(0);
  });

  it("tries an icon again when its URL changes", () => {
    const block = (icon_url: string) => (
      <AuthProvider block={{ ...tracker, icon_url } as never} blockId="b1" index={0} />
    );
    const { container, rerender } = render(block("https://example.com/gone.png"));
    fireEvent.error(container.querySelector("img")!);
    rerender(block("https://example.com/new.png"));
    expect(container.querySelector("img")?.src).toBe("https://example.com/new.png");
  });

  it.each([[{}], [text("")]])("has no description for %j", (description) => {
    renderBlock({ description });
    const group = screen.getByRole("group");
    expect(group.hasAttribute("aria-describedby")).toBe(false);
    expect(group.textContent).toBe("Example TrackerConnect");
  });

  it("counts a missing or unknown is_connected as not connected", () => {
    renderBlock({ is_connected: "yes" });
    expect(screen.getByRole("button").textContent).toBe("Connect");
  });
});
