import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { clickAgainAsync } from "../../elements/test-utils";
import type { ViewLike } from "../../payloads";
import { createEmulator, type Emulator } from "../emulator";
import type { Snapshot } from "../protocol";
import { App } from "./App";
import type { ConnectionStatus, EmulatorClient } from "./client";

/**
 * What the page shows when the app behind the emulator misbehaves, or the emulator goes away. The
 * page talks to a real emulator in-process; the app is a stub `fetch` that fails the way an app
 * does. `failures.test.ts` covers the same cases over real HTTP.
 */

afterEach(cleanup);

const REQUEST_URL = "http://localhost:3000/slack/events";

type AppStub = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const refused: AppStub = async () => {
  throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
};
const hangs: AppStub = (_input, init) =>
  new Promise((_resolve, reject) =>
    init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
  );
const answers =
  (status: number): AppStub =>
  async () =>
    new Response("", { status });

/** An emulator whose app is `app()` at the time of each request, and a page client for it. */
function setup(app: () => AppStub) {
  const emulator = createEmulator({
    requestUrl: REQUEST_URL,
    signingSecret: "secret",
    publicUrl: "http://localhost:4000",
    ackTimeoutMs: 150,
    fetch: (input, init) => app()(input, init),
  });
  let setStatus: (status: ConnectionStatus) => void = () => {};
  const client: EmulatorClient = {
    fetch: (input, init) =>
      emulator.fetch(new Request(new URL(String(input), "http://localhost:4000"), init)),
    subscribe(onSnapshot, onStatus) {
      setStatus = onStatus;
      onStatus("open");
      onSnapshot(emulator.snapshot());
      return emulator.state.subscribe((snapshot: Snapshot) => onSnapshot(snapshot));
    },
  };
  return { emulator, client, status: (s: ConnectionStatus) => act(() => setStatus(s)) };
}

function postButton(emulator: Emulator) {
  emulator.state.messages = [
    emulator.state.botMessage("C0123456789", {
      text: "Deploy?",
      blocks: [
        {
          type: "actions",
          block_id: "actions",
          elements: [{ type: "button", action_id: "go", text: { type: "plain_text", text: "Go" } }],
        },
      ],
    }),
  ];
}

function openModal(emulator: Emulator) {
  const view: ViewLike = {
    type: "modal",
    callback_id: "form",
    title: { type: "plain_text", text: "Form" },
    submit: { type: "plain_text", text: "Save" },
    blocks: [{ type: "section", text: { type: "plain_text", text: "Ready?" } }],
  };
  emulator.state.modals = [emulator.state.storeView(view)];
}

const busy = (container: HTMLElement) => container.querySelector(".sbk-actions[aria-busy]");

describe("the block-kit dev page when things fail", () => {
  it("says the app isn't running, and stops the button's spinner", async () => {
    const { emulator, client } = setup(() => refused);
    postButton(emulator);
    const { container } = render(<App client={client} />);

    fireEvent.click(await screen.findByRole("button", { name: "Go" }));
    const banner = await screen.findByRole("alert");
    expect(banner.textContent).toBe(
      `Couldn't reach ${REQUEST_URL}. Is your app running? (ECONNREFUSED)`,
    );
    await waitFor(() => expect(busy(container)).toBeNull());
  });

  it("shows the spinner while the app hangs, then stops it and says why", async () => {
    const { emulator, client } = setup(() => hangs);
    postButton(emulator);
    const { container } = render(<App client={client} />);

    fireEvent.click(await screen.findByRole("button", { name: "Go" }));
    await waitFor(() => expect(busy(container)).not.toBeNull());
    await waitFor(() => expect(busy(container)).toBeNull());
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /didn't answer block_actions within 0\.15 seconds/,
    );
  });

  it("keeps a modal open, with Save usable again, when the app hangs on the submit", async () => {
    const { emulator, client } = setup(() => hangs);
    openModal(emulator);
    render(<App client={client} />);

    const save = await screen.findByRole("button", { name: "Save" });
    fireEvent.click(save);
    expect((await screen.findByRole("alert")).textContent).toMatch(/didn't answer view_submission/);
    expect(screen.getByRole("heading", { name: "Form" })).toBeTruthy();
    expect((save as HTMLButtonElement).disabled).toBe(false);

    // Submitting again sends it again.
    fireEvent.click(save);
    await waitFor(() =>
      expect(emulator.state.log.filter((e) => e.name === "view_submission")).toHaveLength(2),
    );
    expect(emulator.state.modals).toHaveLength(1);
  });

  it("names the signing secret when the app answers 401", async () => {
    const { emulator, client } = setup(() => answers(401));
    postButton(emulator);
    render(<App client={client} />);
    fireEvent.click(await screen.findByRole("button", { name: "Go" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "its signing secret isn't block-kit dev's",
    );
  });

  it("clears the banner once the app answers", async () => {
    let app = refused;
    const { emulator, client } = setup(() => app);
    postButton(emulator);
    render(<App client={client} />);

    fireEvent.click(await screen.findByRole("button", { name: "Go" }));
    await screen.findByRole("alert");
    app = answers(200);
    await clickAgainAsync(screen.getByRole("button", { name: "Go" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("says when it loses the emulator, and recovers when it's back", async () => {
    const { client, status } = setup(() => answers(200));
    render(<App client={client} />);
    await screen.findByRole("heading", { name: "# general" });
    expect(screen.queryByRole("alert")).toBeNull();

    status("lost");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Lost the connection to block-kit dev. Is it still running? Reconnecting…",
    );
    status("open");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});

it("keeps a message being composed with an input method until Enter is pressed again", async () => {
  const { client } = setup(() => refused);
  render(<App client={client} />);
  const field = (await screen.findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement;
  fireEvent.change(field, { target: { value: "日本" } });

  fireEvent.keyDown(field, { key: "Enter", isComposing: true, keyCode: 229 });
  expect(field.value).toBe("日本");

  fireEvent.keyDown(field, { key: "Enter", keyCode: 13 });
  expect(field.value).toBe("");
});
