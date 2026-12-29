import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider, type DirectoryEntry } from "../context";
import { Message } from "../Message";
import { clickAsync, keyDownAsync } from "./test-utils";

// Slack picks only the people and channels it lists: in its recordings Enter and Tab pick the match
// of what's typed (`contexts/multi_users_select/accessory@dialog-pick-user`), and none shows it
// taking the typed text itself. Taking a typed ID stands in for its search of the workspace, so
// these say when typed text is an ID and when it's only a search.

afterEach(cleanup);

const plain = (text: string) => ({ type: "plain_text", text });

/** "gr" finds the second entry of each list. */
const PEOPLE: DirectoryEntry[] = [
  { type: "user", id: "U01", name: "ada" },
  { type: "user", id: "U02", name: "grace" },
];
const CHANNELS: DirectoryEntry[] = [
  { type: "channel", id: "C01", name: "general" },
  { type: "channel", id: "C02", name: "growth" },
];

const SOURCES = [
  { source: "users", one: "user", directory: PEOPLE, match: "U02", unlisted: "U0123456789" },
  {
    source: "conversations",
    one: "conversation",
    directory: CHANNELS,
    match: "C02",
    unlisted: "D0123456789",
  },
  {
    source: "channels",
    one: "channel",
    directory: CHANNELS,
    match: "C02",
    unlisted: "C0123456789",
  },
];

function open(type: string, layout: "accessory" | "actions", directory?: DirectoryEntry[]) {
  const onAction = vi.fn();
  const element = { type, action_id: "a1", placeholder: plain("Pick") };
  render(
    <BlockKitProvider
      onAction={onAction}
      resolvers={directory ? { directory: () => directory } : undefined}
    >
      <Message
        blocks={
          [
            layout === "accessory"
              ? { type: "section", block_id: "b1", text: plain("Who?"), accessory: element }
              : { type: "actions", block_id: "b1", elements: [element] },
          ] as never
        }
      />
    </BlockKitProvider>,
  );
  if (layout === "accessory") fireEvent.click(screen.getByRole("button", { name: "Pick" }));
  const input = screen.getByRole("combobox");
  fireEvent.click(input);
  return { input, onAction };
}

const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

async function press(input: HTMLElement, ...keys: string[]) {
  for (const key of keys) await keyDownAsync(input, key);
}

describe.each(SOURCES)("typing into a $source select", (source) => {
  const { directory, match, unlisted } = source;

  describe("in the selection dialog", () => {
    const openDialog = (entries?: DirectoryEntry[]) =>
      open(`multi_${source.source}_select`, "accessory", entries);
    /** What Confirm sends to the app. */
    async function confirmed(onAction: ReturnType<typeof vi.fn>) {
      await clickAsync(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
      expect(onAction).toHaveBeenCalledTimes(1);
      return onAction.mock.calls[0]![0][`selected_${source.source}`];
    }

    it("sends only the match after a click on it and Enter", async () => {
      const { input, onAction } = openDialog(directory);
      type(input, "gr");
      await clickAsync(screen.getByRole("option"));
      await press(input, "Enter");
      expect(await confirmed(onAction)).toEqual([match]);
    });

    it("sends nothing for Enter past the last match", async () => {
      const { input, onAction } = openDialog(directory);
      type(input, "gr");
      await press(input, "ArrowDown", "ArrowDown", "Enter");
      expect(await confirmed(onAction)).toEqual([]);
    });

    it("sends nothing for a name nobody has, and keeps it in the field", async () => {
      const { input, onAction } = openDialog(directory);
      type(input, "grx");
      await press(input, "Enter");
      expect((input as HTMLInputElement).value).toBe("grx");
      expect(await confirmed(onAction)).toEqual([]);
    });

    it("sends an ID the directory doesn't list, also after a pick", async () => {
      const { input, onAction } = openDialog(directory);
      type(input, "gr");
      await clickAsync(screen.getByRole("option"));
      type(input, unlisted);
      await press(input, "Enter");
      expect(await confirmed(onAction)).toEqual([match, unlisted]);
    });

    it("sends the listed one whose ID is typed, once", async () => {
      const { input, onAction } = openDialog(directory);
      for (const id of [match, match]) {
        type(input, id);
        await press(input, "Enter");
      }
      expect(await confirmed(onAction)).toEqual([match]);
    });

    it("takes any typed ID without a directory", async () => {
      const { input, onAction } = openDialog();
      type(input, "someone");
      await press(input, "Enter");
      expect(await confirmed(onAction)).toEqual(["someone"]);
    });
  });

  describe.each([
    {
      kind: "single",
      name: `${source.source}_select`,
      field: `selected_${source.one}`,
      sent: (id: string): unknown => id,
      // Its list has closed, so Enter picks nothing more.
      enters: (): unknown[] => [],
    },
    {
      kind: "multi",
      name: `multi_${source.source}_select`,
      field: `selected_${source.source}`,
      sent: (id: string): unknown => [id],
      // In a message its list stays open on the gray first row, which Enter picks next
      // (extra/input/multi-select-kinds@click-person).
      enters: (id: string): unknown[] => [[id, directory[0]!.id]],
    },
  ])("in the field of a $kind select", ({ name, field, sent, enters }) => {
    const values = (onAction: ReturnType<typeof vi.fn>) =>
      onAction.mock.calls.map(([action]) => action[field]);

    it("sends the match after a click on it, and never the typed text after Enter", async () => {
      const { input, onAction } = open(name, "actions", directory);
      type(input, "gr");
      await clickAsync(screen.getByRole("option"));
      await press(input, "Enter");
      expect(values(onAction)).toEqual([sent(match), ...enters(match)]);
    });

    it("sends nothing for Enter past the last match", async () => {
      const { input, onAction } = open(name, "actions", directory);
      type(input, "gr");
      await press(input, "ArrowDown", "ArrowDown", "Enter");
      expect(values(onAction)).toEqual([]);
    });

    it("sends nothing for a name nobody has", async () => {
      const { input, onAction } = open(name, "actions", directory);
      type(input, "grx");
      await press(input, "Enter");
      expect(values(onAction)).toEqual([]);
    });

    it("sends an ID the directory doesn't list", async () => {
      const { input, onAction } = open(name, "actions", directory);
      type(input, unlisted);
      await press(input, "Enter");
      expect(values(onAction)).toEqual([sent(unlisted)]);
    });

    it("takes any typed ID without a directory", async () => {
      const { input, onAction } = open(name, "actions");
      type(input, "someone");
      await press(input, "Enter");
      expect(values(onAction)).toEqual([sent("someone")]);
    });
  });
});

// A pasted ID and Enter can arrive before React has moved the highlight off the emptied list.
it("takes an ID when Enter comes right after it", async () => {
  const { input, onAction } = open("users_select", "actions", PEOPLE);
  await act(async () => {
    fireEvent.change(input, { target: { value: "U0123456789" } });
    fireEvent.keyDown(input, { key: "Enter" });
  });
  expect(onAction.mock.calls.map(([action]) => action.selected_user)).toEqual(["U0123456789"]);
});

describe.each([
  { where: "a dialog", name: "multi_channels_select", layout: "accessory" },
  { where: "a multi select's field", name: "multi_channels_select", layout: "actions" },
  { where: "a single select's field", name: "channels_select", layout: "actions" },
] as const)("typing into $where", ({ name, layout }) => {
  /** What the app is sent for each action, after Confirm in the dialog. */
  async function sent(onAction: ReturnType<typeof vi.fn>) {
    if (layout === "accessory") await clickAsync(screen.getByRole("button", { name: "Confirm" }));
    return onAction.mock.calls.flatMap(
      ([action]) => action.selected_channels ?? action.selected_channel,
    );
  }

  it("takes nothing while the list has a match, though it looks like an ID", async () => {
    const { input, onAction } = open(name, layout, [{ type: "channel", id: "C01", name: "g24" }]);
    type(input, "G24");
    await press(input, "ArrowDown", "ArrowDown", "Enter");
    expect(await sent(onAction)).toEqual([]);
  });

  it("takes a listed ID that doesn't look like Slack's", async () => {
    const { input, onAction } = open(name, layout, [
      { type: "channel", id: "room-7", name: "growth" },
    ]);
    type(input, "room-7");
    await press(input, "Enter");
    expect(await sent(onAction)).toEqual(["room-7"]);
  });
});

describe("a directory with nobody in it", () => {
  it("takes no name for an ID", async () => {
    const { input, onAction } = open("users_select", "actions", []);
    type(input, "gr");
    await press(input, "Enter");
    expect(onAction).not.toHaveBeenCalled();
  });
});

// Slack's IDs are capitals and digits, some of them without a digit.
describe("typed text the directory has no match for", () => {
  async function sentAfterEnter(typed: string) {
    const { input, onAction } = open("users_select", "actions", PEOPLE);
    type(input, typed);
    await press(input, "Enter");
    return onAction.mock.calls.map(([action]) => action.selected_user);
  }

  it.each(["USLACKBOT", "W0123456789", "G0123456789", "U99"])("%s is an ID", async (typed) => {
    expect(await sentAfterEnter(typed)).toEqual([typed]);
  });

  it.each(["DAVE", "u0123456789", "U0123 456789"])("%s is a search", async (typed) => {
    expect(await sentAfterEnter(typed)).toEqual([]);
  });
});
