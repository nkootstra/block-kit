import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "../context";
import { Message } from "../Message";
import { clickAsync, keyDownAsync } from "./test-utils";

afterEach(cleanup);

const plain = (text: string) => ({ type: "plain_text", text, emoji: true });
const option = (text: string, value: string) => ({ text: plain(text), value });

function renderAccessory(extra: Record<string, unknown> = {}, onAction = vi.fn()) {
  render(
    <BlockKitProvider onAction={onAction}>
      <Message
        blocks={
          [
            {
              type: "section",
              block_id: "b1",
              text: { type: "mrkdwn", text: "Pick some" },
              accessory: {
                type: "multi_static_select",
                action_id: "a1",
                placeholder: plain("Select options"),
                options: [option("Alpha", "a"), option("Bravo", "b"), option("Charlie", "c")],
                ...extra,
              },
            },
          ] as never
        }
      />
    </BlockKitProvider>,
  );
  return onAction;
}

const trigger = (name: string | RegExp = "Select options") => screen.getByRole("button", { name });
const dialog = () => screen.getByRole("dialog", { name: "Select options" });

const field = () => within(dialog()).getByRole("combobox");

async function pick(...labels: string[]) {
  fireEvent.click(field());
  for (const label of labels) await clickAsync(screen.getByRole("option", { name: label }));
}

describe("a multi_static_select section accessory", () => {
  it("opens Slack's Select options dialog and sends one action on Confirm", async () => {
    const onAction = renderAccessory();
    fireEvent.click(trigger());
    await pick("Alpha", "Charlie");
    // The list stays open while picking, and nothing is sent yet.
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(onAction).not.toHaveBeenCalled();
    await clickAsync(within(dialog()).getByRole("button", { name: "Confirm" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "multi_static_select",
        action_id: "a1",
        block_id: "b1",
        selected_options: [option("Alpha", "a"), option("Charlie", "c")],
        placeholder: plain("Select options"),
      }),
      expect.anything(),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger("2 selected")).toBeTruthy();
  });

  // Checked in the Slack client (a section's multi_static_select, sent with Block Kit Builder's
  // Preview in Slack): picks show on the button at once, Escape and the close button keep them,
  // Cancel goes back to what the dialog opened with, and nothing is sent until Confirm.
  it("shows the picks on its button while the dialog is open", async () => {
    const onAction = renderAccessory();
    fireEvent.click(trigger());
    await pick("Bravo");
    expect(trigger("1 selected")).toBeTruthy();
    expect(onAction).not.toHaveBeenCalled();
  });

  it("keeps the picks on Escape and with the close button, without sending them", async () => {
    const onAction = renderAccessory();
    fireEvent.click(trigger());
    await pick("Bravo");
    await keyDownAsync(field(), "Escape");
    await keyDownAsync(field(), "Escape");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger("1 selected")).toBeTruthy();
    fireEvent.click(trigger("1 selected"));
    expect(within(dialog()).getByText("Bravo")).toBeTruthy();
    await pick("Charlie");
    await clickAsync(within(dialog()).getByRole("button", { name: "Close" }));
    expect(trigger("2 selected")).toBeTruthy();
    expect(onAction).not.toHaveBeenCalled();
  });

  // contexts/multi_static_select/accessory@dialog-escape, @dialog-escape-tab (29 December 2026).
  it.each([
    ["opened with a click", () => pick("Bravo")],
    ["opened with an arrow key", () => keyDownAsync(field(), "ArrowDown")],
  ])("closes only a list %s on Escape, and the dialog on the next one", async (_, open) => {
    renderAccessory();
    fireEvent.click(trigger());
    act(() => field().focus());
    await keyDownAsync(field(), "Escape");
    await open();
    expect(screen.getByRole("listbox")).toBeTruthy();
    await keyDownAsync(field(), "Escape");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(dialog()).toBeTruthy();
    expect(document.activeElement).toBe(field());
    await keyDownAsync(field(), "Escape");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // contexts/multi_static_select/accessory@dialog-escape-typed.
  it("keeps what's typed when Escape closes the list, for the next time it opens", async () => {
    renderAccessory();
    fireEvent.click(trigger());
    fireEvent.change(field(), { target: { value: "br" } });
    await keyDownAsync(field(), "Escape");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect((field() as HTMLInputElement).value).toBe("br");
    await keyDownAsync(field(), "ArrowDown");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Bravo"]);
  });

  // contexts/multi_static_select/accessory@dialog-escape-typed-tab.
  it("clears what Escape left in the field when Tab leaves it", async () => {
    renderAccessory();
    fireEvent.click(trigger());
    act(() => field().focus());
    fireEvent.change(field(), { target: { value: "br" } });
    await keyDownAsync(field(), "Escape");
    act(() => within(dialog()).getByRole("button", { name: "Cancel" }).focus());
    expect((field() as HTMLInputElement).value).toBe("");
    act(() => field().focus());
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });

  it("goes back to the picks it opened with on Cancel", async () => {
    const onAction = renderAccessory();
    fireEvent.click(trigger());
    await pick("Alpha");
    await keyDownAsync(field(), "Escape");
    await keyDownAsync(field(), "Escape");
    fireEvent.click(trigger("1 selected"));
    await pick("Bravo");
    expect(trigger("2 selected")).toBeTruthy();
    await clickAsync(within(dialog()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger("1 selected")).toBeTruthy();
    fireEvent.click(trigger("1 selected"));
    expect(within(dialog()).queryByText("Bravo")).toBeNull();
    expect(onAction).not.toHaveBeenCalled();
  });

  it("starts from the chosen options and removes one with its chip's button", async () => {
    const onAction = renderAccessory({
      initial_options: [option("Alpha", "a"), option("Bravo", "b")],
    });
    fireEvent.click(trigger("2 selected"));
    await clickAsync(within(dialog()).getByRole("button", { name: "Remove Alpha" }));
    await clickAsync(within(dialog()).getByRole("button", { name: "Confirm" }));
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ selected_options: [option("Bravo", "b")] }),
      expect.anything(),
    );
    expect(trigger("1 selected")).toBeTruthy();
  });

  // The "x" goes with its chip, and a focus on it would go to the page behind the dialog.
  it("moves the focus from a removed chip's button to the field, with its list closed", async () => {
    renderAccessory({ initial_options: [option("Alpha", "a")] });
    fireEvent.click(trigger("1 selected"));
    const remove = within(dialog()).getByRole("button", { name: "Remove Alpha" });
    await act(async () => remove.focus());
    // Enter and Space on a button also click it, with no pointer behind the click.
    await act(async () => void fireEvent.click(remove, { detail: 0 }));
    expect(document.activeElement).toBe(within(dialog()).getByRole("combobox"));
    // Open, the next Tab would pick its first row.
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  // The second press focuses nothing, as the field has the focus, so the next focus still counts as
  // that press's and would open the list.
  it("leaves the list closed as a chip's button hands the focus to a field that was clicked twice", async () => {
    renderAccessory({ initial_options: [option("Alpha", "a"), option("Bravo", "b")] });
    fireEvent.click(trigger("2 selected"));
    const field = within(dialog()).getByRole("combobox");
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        fireEvent.pointerDown(field);
        field.focus();
        fireEvent.click(field);
      });
    }
    const remove = within(dialog()).getByRole("button", { name: "Remove Bravo" });
    await act(async () => void fireEvent.keyDown(field, { key: "Tab", shiftKey: true }));
    await act(async () => remove.focus());
    await act(async () => void fireEvent.click(remove, { detail: 0 }));
    expect(document.activeElement).toBe(field);
    expect(screen.queryByRole("listbox")).toBeNull();
    // With the list open, Tab would pick its gray first row instead of moving on.
    expect(await keyDownAsync(field, "Tab")).toBe(true);
    expect(within(dialog()).queryByRole("button", { name: "Remove Bravo" })).toBeNull();
  });

  /** A press of the mouse, as the browser does it: the focus moves unless the press is prevented. */
  async function press(button: HTMLElement) {
    await act(async () => {
      if (fireEvent.mouseDown(button)) button.focus();
      fireEvent.mouseUp(button);
      fireEvent.click(button, { detail: 1 });
    });
  }

  // contexts/multi_static_select/accessory@dialog-remove.
  it("only closes the open list on a press on a chip's button, and removes the chip on the next", async () => {
    renderAccessory();
    fireEvent.click(trigger());
    await pick("Alpha", "Bravo");
    const field = within(dialog()).getByRole("combobox");
    await act(async () => field.focus());
    const remove = within(dialog()).getByRole("button", { name: "Remove Alpha" });
    await press(remove);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(within(dialog()).getByRole("button", { name: "Remove Alpha" })).toBeTruthy();
    expect(document.activeElement).toBe(field);

    await press(remove);
    expect(within(dialog()).queryByRole("button", { name: "Remove Alpha" })).toBeNull();
    expect(within(dialog()).getByRole("button", { name: "Remove Bravo" })).toBeTruthy();
    expect(document.activeElement).toBe(field);
    expect(screen.queryByRole("listbox")).toBeNull();
    await keyDownAsync(field, "ArrowDown");
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  it("removes a chip with a key while the list is open, and closes the list", async () => {
    renderAccessory();
    fireEvent.click(trigger());
    await pick("Alpha");
    const remove = within(dialog()).getByRole("button", { name: "Remove Alpha" });
    await act(async () => remove.focus());
    await act(async () => void fireEvent.click(remove, { detail: 0 }));
    expect(within(dialog()).queryByRole("button", { name: "Remove Alpha" })).toBeNull();
    expect(document.activeElement).toBe(within(dialog()).getByRole("combobox"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("keeps the focus in the dialog when a press removes a chip", async () => {
    renderAccessory({ initial_options: [option("Alpha", "a")] });
    fireEvent.click(trigger("1 selected"));
    const remove = within(dialog()).getByRole("button", { name: "Remove Alpha" });
    await act(async () => remove.focus());
    await act(async () => void fireEvent.click(remove, { detail: 1 }));
    expect(document.activeElement).toBe(dialog());
  });

  // Slack focuses the dialog, not its field: the field opens without its focus ring
  // (`catalog/section/multi-static-select@dialog`), and Tab moves into it.
  it("moves focus to the dialog and back to the button when it closes", async () => {
    renderAccessory();
    const button = trigger();
    await act(async () => fireEvent.click(button));
    expect(dialog()).toBe(document.activeElement);
    await clickAsync(within(dialog()).getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(button);
  });

  // Checked in Block Kit Builder: with "Gamma Delta" in the list, "del" finds it and "eta" finds
  // nothing.
  it("filters its list by the start of a word, not by any part of one", async () => {
    renderAccessory({ options: [option("Alpha Beta", "a"), option("Gamma Delta", "g")] });
    fireEvent.click(trigger());
    const field = within(dialog()).getByRole("combobox");
    await act(async () => fireEvent.click(field));
    await act(async () => fireEvent.change(field, { target: { value: "del" } }));
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("option", { name: /Gamma Delta/ })).toBeTruthy();
    await act(async () => fireEvent.change(field, { target: { value: "eta" } }));
    expect(screen.queryAllByRole("option")).toEqual([]);
  });

  // A click opens the list on a grayed first row with an Enter key, as Tab does (no recaptured
  // reference shows a click-opened list, so this is kept as it was), and ArrowDown highlights that
  // row (`contexts/multi_static_select/accessory@open-focus-option-1`).
  it("opens its list on a click with the first row grayed", async () => {
    renderAccessory();
    fireEvent.click(trigger());
    const field = within(dialog()).getByRole("combobox");
    await act(async () => fireEvent.click(field));
    const alpha = screen.getByRole("option", { name: /Alpha/ });
    expect(alpha.hasAttribute("data-typed")).toBe(true);
    expect(alpha.textContent).toContain("Enter");
    expect(field.getAttribute("aria-activedescendant")).toBeNull();
    await keyDownAsync(field, "ArrowDown");
    const active = field.getAttribute("aria-activedescendant");
    expect(active && document.getElementById(active)?.textContent).toBe("Alpha");
  });

  // contexts/multi_static_select/accessory@dialog-escape-tab.
  it("opens its list on an arrow key with the first row in blue", async () => {
    renderAccessory();
    fireEvent.click(trigger());
    act(() => field().focus());
    await keyDownAsync(field(), "Escape");
    await keyDownAsync(field(), "ArrowDown");
    const active = field().getAttribute("aria-activedescendant");
    expect(active && document.getElementById(active)?.textContent).toBe("Alpha");
  });

  // `extra/actions/multi-confirm@side-asks`, `@side-yes` and `@side-no`.
  describe("with a confirm", () => {
    const confirm = {
      title: plain("Change it?"),
      text: { type: "mrkdwn", text: "This changes the *release plan*." },
      confirm: plain("Yes, change it"),
      deny: plain("Keep it"),
    };
    const question = () => within(dialog()).getByRole("alertdialog", { name: "Change it?" });
    async function askAboutAlpha() {
      const onAction = renderAccessory({ confirm });
      await act(async () => fireEvent.click(trigger()));
      await pick("Alpha");
      // A real press on Confirm closes the list; a scripted click doesn't.
      await keyDownAsync(field(), "Escape");
      await clickAsync(within(dialog()).getByRole("button", { name: "Confirm" }));
      return onAction;
    }

    it("asks in the dialog itself, starting on the deny button", async () => {
      const onAction = await askAboutAlpha();
      expect(within(question()).getByText("This changes the *release plan*.")).toBeTruthy();
      expect(document.activeElement).toBe(
        within(question()).getByRole("button", { name: "Keep it" }),
      );
      // What's under the question can't be used meanwhile.
      const close = within(dialog()).getByLabelText("Close");
      expect(close.closest("[inert]")).not.toBeNull();
      expect(within(dialog()).getByText("Cancel").closest("[inert]")).not.toBeNull();
      expect(onAction).not.toHaveBeenCalled();
    });

    it("sends the picks after a yes and gives the focus back to the select", async () => {
      const onAction = await askAboutAlpha();
      await clickAsync(screen.getByRole("button", { name: "Yes, change it" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(trigger("1 selected"));
      expect(onAction).toHaveBeenCalledTimes(1);
    });

    it("goes back to the picks after a no, with the focus on the dialog", async () => {
      const onAction = await askAboutAlpha();
      await clickAsync(screen.getByRole("button", { name: "Keep it" }));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(document.activeElement).toBe(dialog());
      expect(document.querySelector("[inert]")).toBeNull();
      expect(within(dialog()).getByRole("button", { name: "Remove Alpha" })).toBeTruthy();
      expect(onAction).not.toHaveBeenCalled();
    });

    it("goes back to the picks on Escape, and closes unsent on the next one", async () => {
      const onAction = await askAboutAlpha();
      await keyDownAsync(document.activeElement!, "Escape");
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(document.activeElement).toBe(dialog());
      expect(within(dialog()).getByRole("button", { name: "Remove Alpha" })).toBeTruthy();
      await keyDownAsync(dialog(), "Escape");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(trigger("1 selected"));
      expect(onAction).not.toHaveBeenCalled();
    });

    // The title is inert while it asks, and an inert element names nothing in Chromium.
    it("keeps the dialog's name while it asks", async () => {
      await askAboutAlpha();
      expect(screen.getByRole("dialog").getAttribute("aria-label")).toBe("Select options");
    });

    it("ignores a held Enter and the second click of a double click", async () => {
      const onAction = await askAboutAlpha();
      const yes = within(question()).getByRole("button", { name: "Yes, change it" });
      await act(async () => fireEvent.click(yes, { detail: 2 }));
      expect(fireEvent.keyDown(yes, { key: "Enter", repeat: true })).toBe(false);
      expect(question()).toBeTruthy();
      expect(onAction).not.toHaveBeenCalled();
    });

    // extra/actions/multi-confirm-marks@marks-ask and @plain-asks.
    it.each([
      [
        "mrkdwn",
        "The _release_ :seedling: 🌱 for <@U0123456789> & Q&amp;A.\nRead https://example.com/plan & <https://example.com|the notes>.",
        "The _release_ :seedling: :seedling: for <@U0123456789> &amp; Q&amp;A.\nRead <https://example.com/plan> &amp; <https://example.com|the notes>.",
      ],
      [
        "plain_text",
        "The *release* 🌱 &amp; https://example.com/plan",
        "The *release* :seedling: &amp; https://example.com/plan",
      ],
      [
        // extra/actions/multi-confirm-ampersands@plain-asks.
        "plain_text",
        "Costs & time, 1 < 2 > 0, https://example.com/?a=1&b=2.",
        "Costs &amp; time, 1 &lt; 2 &gt; 0, https://example.com/?a=1&amp;b=2.",
      ],
    ])("shows its %s as Slack stores it, with nothing drawn", async (type, text, shown) => {
      renderAccessory({ confirm: { ...confirm, text: { type, text } } });
      await act(async () => fireEvent.click(trigger()));
      await clickAsync(within(dialog()).getByRole("button", { name: "Confirm" }));
      const description = document.getElementById(question().getAttribute("aria-describedby")!)!;
      expect(description.textContent).toBe(shown);
      expect(description.children).toHaveLength(0);
      expect(description.dataset.text).toBe(text);
    });

    it("keeps Tab between the question's buttons", async () => {
      await askAboutAlpha();
      const [keep, yes] = within(question()).getAllByRole("button");
      yes!.focus();
      await keyDownAsync(yes!, "Tab");
      expect(document.activeElement).toBe(keep);
      await act(async () => fireEvent.keyDown(keep!, { key: "Tab", shiftKey: true }));
      expect(document.activeElement).toBe(yes);
    });
  });

  // `contexts/multi_static_select/accessory@dialog-tab`: Tab goes Close, the field, Cancel,
  // Confirm, then back to Close; focus never leaves Slack's dialog.
  it("keeps Tab inside the dialog", async () => {
    renderAccessory();
    await act(async () => fireEvent.click(trigger()));
    const close = within(dialog()).getByRole("button", { name: "Close" });
    const confirm = within(dialog()).getByRole("button", { name: "Confirm" });
    confirm.focus();
    await keyDownAsync(confirm, "Tab");
    expect(document.activeElement).toBe(close);
    await act(async () => fireEvent.keyDown(close, { key: "Tab", shiftKey: true }));
    expect(document.activeElement).toBe(confirm);
    // From the dialog itself, which has the focus as it opens, Shift+Tab goes to Confirm too.
    dialog().focus();
    await act(async () => fireEvent.keyDown(dialog(), { key: "Tab", shiftKey: true }));
    expect(document.activeElement).toBe(confirm);
  });

  // The same recording: the field Tab reaches opens its list, with nothing highlighted.
  it("opens its list when the field takes the focus", async () => {
    renderAccessory();
    await act(async () => fireEvent.click(trigger()));
    const field = within(dialog()).getByRole("combobox");
    await act(async () => fireEvent.focus(field));
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(field.getAttribute("aria-activedescendant")).toBeNull();
    // A click on the field focuses it and clicks it: the list stays open.
    await keyDownAsync(field, "Tab");
    expect(screen.queryByRole("listbox")).toBeNull();
    await act(async () => {
      fireEvent.focus(field);
      fireEvent.click(field);
    });
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  // `contexts/multi_static_select/accessory@dialog-focus-tab-3` (28 December 2026): Tab onto the
  // field opens its list on a gray first row, and the next Tab picks that row and closes the list.
  it("picks the gray first row on Tab", async () => {
    renderAccessory();
    await act(async () => fireEvent.click(trigger()));
    const field = within(dialog()).getByRole("combobox");
    await act(async () => fireEvent.focus(field));
    expect(screen.getByRole("option", { name: /Alpha/ }).hasAttribute("data-typed")).toBe(true);
    await keyDownAsync(field, "Tab");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(within(dialog()).getByRole("button", { name: "Remove Alpha" })).toBeTruthy();
  });

  // Block Kit Builder, 28 December 2026. Tabbing through the dialog would add a pick otherwise.
  it("leaves the list closed when Tab reaches the field of a select with picks, until ArrowDown", async () => {
    renderAccessory({ initial_options: [option("Bravo", "b")] });
    await act(async () => fireEvent.click(trigger("1 selected")));
    const field = within(dialog()).getByRole("combobox");
    await act(async () => fireEvent.focus(field));
    expect(screen.queryByRole("listbox")).toBeNull();
    await keyDownAsync(field, "ArrowDown");
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  // contexts/multi_static_select/accessory@dialog-backspace, @dialog-mark-moves, @dialog-mark-open and
  // @dialog-mark-type.
  describe("with picks and nothing typed", () => {
    async function openWithPicks() {
      const onAction = renderAccessory({
        initial_options: [option("Alpha", "a"), option("Bravo", "b"), option("Charlie", "c")],
      });
      await act(async () => fireEvent.click(trigger("3 selected")));
      const field = within(dialog()).getByRole<HTMLInputElement>("combobox");
      await act(async () => field.focus());
      return { field, onAction };
    }
    const chips = () =>
      within(dialog())
        .queryAllByRole("button", { name: /^Remove/ })
        .map((b) => b.getAttribute("aria-label")!.replace("Remove ", ""));
    const marked = () => document.querySelector(".sbk-select__chip--marked")?.textContent;

    const clickChip = async (name: string) => {
      const chip = within(dialog()).getByText(name, { selector: ".sbk-select__chip *" });
      await act(async () => void fireEvent.pointerDown(chip));
      await act(async () => void fireEvent.mouseDown(chip));
      await clickAsync(chip);
    };

    // extra/fidelity/multi-static-select/picked-accessory@chip-click and @chip-click-again.
    it("marks a clicked chip and leaves the list closed, so Backspace takes that chip", async () => {
      const { field } = await openWithPicks();
      act(() => dialog().focus());
      await clickChip("Alpha");
      await clickChip("Bravo");
      expect(marked()).toBe("Bravo");
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(document.activeElement).toBe(field);
      await keyDownAsync(field, "Backspace");
      expect(chips()).toEqual(["Alpha", "Charlie"]);
    });

    // extra/fidelity/multi-static-select/picked-accessory@chip-click-open.
    it("only closes an open list on a click on a chip", async () => {
      const { field } = await openWithPicks();
      await keyDownAsync(field, "ArrowDown");
      expect(screen.getByRole("listbox")).toBeTruthy();
      await clickChip("Alpha");
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(marked()).toBeUndefined();
      expect(document.activeElement).toBe(field);
      expect(chips()).toHaveLength(3);
    });

    // extra/fidelity/multi-static-select/picked-accessory@chip-click-typed-open.
    it("closes the open list and clears what's typed on a click on a chip, and marks none", async () => {
      const { field } = await openWithPicks();
      await act(async () => void fireEvent.change(field, { target: { value: "a" } }));
      await clickChip("Alpha");
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(field.value).toBe("");
      expect(marked()).toBeUndefined();
    });

    // extra/fidelity/multi-static-select/picked-accessory@chip-click-typed-closed.
    it("marks a clicked chip with text left by Escape, and Backspace takes only that chip", async () => {
      const { field } = await openWithPicks();
      await act(async () => void fireEvent.change(field, { target: { value: "a" } }));
      await keyDownAsync(field, "Escape");
      await clickChip("Alpha");
      expect(marked()).toBe("Alpha");
      expect(await keyDownAsync(field, "Backspace")).toBe(false);
      expect(chips()).toEqual(["Bravo", "Charlie"]);
      expect(field.value).toBe("a");
      expect(screen.queryByRole("listbox")).toBeNull();
    });

    describe("with typed text left by Escape and a chip clicked", () => {
      async function leaveTyped(clicked: string) {
        const all = await openWithPicks();
        await act(async () => void fireEvent.change(all.field, { target: { value: "a" } }));
        await keyDownAsync(all.field, "Escape");
        await clickChip(clicked);
        return all.field;
      }

      // extra/fidelity/multi-static-select/picked-accessory@chip-click-typed-backspaces.
      it("takes the chip before it with the next Backspace, and leaves the text", async () => {
        const field = await leaveTyped("Bravo");
        await keyDownAsync(field, "Backspace");
        expect(marked()).toBe("Alpha");
        await keyDownAsync(field, "Backspace");
        expect(chips()).toEqual(["Charlie"]);
        expect(field.value).toBe("a");
      });

      // extra/fidelity/multi-static-select/picked-accessory@chip-click-typed-on.
      it("takes the chip before it too when typing goes on", async () => {
        const field = await leaveTyped("Bravo");
        await keyDownAsync(field, "Backspace");
        await act(async () => void fireEvent.change(field, { target: { value: "al" } }));
        expect(chips()).toEqual(["Charlie"]);
        expect(field.value).toBe("al");
      });

      // extra/fidelity/multi-static-select/picked-accessory@chip-click-typed-down.
      it("leaves the text and a list ArrowDown opened as Backspace takes the chip", async () => {
        const field = await leaveTyped("Alpha");
        await keyDownAsync(field, "ArrowDown");
        await keyDownAsync(field, "Backspace");
        expect(chips()).toEqual(["Bravo", "Charlie"]);
        expect(field.value).toBe("a");
        expect(screen.getByRole("listbox")).toBeTruthy();
      });
    });

    it("marks the last pick with Backspace, and removes it with the next, unsent", async () => {
      const { field, onAction } = await openWithPicks();
      await keyDownAsync(field, "Backspace");
      expect(chips()).toEqual(["Alpha", "Bravo", "Charlie"]);
      expect(marked()).toBe("Charlie");
      expect(within(dialog()).getByRole("status").textContent).toContain("Charlie marked");
      await keyDownAsync(field, "Backspace");
      expect(chips()).toEqual(["Alpha", "Bravo"]);
      expect(marked()).toBe("Bravo");
      expect(within(dialog()).getByRole("status").textContent).toBe(
        "Charlie removed. Bravo marked, press Backspace to remove",
      );
      expect(document.activeElement).toBe(field);
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(onAction).not.toHaveBeenCalled();
    });

    it("closes the open list with the first Backspace, and keeps the mark as ArrowDown opens it", async () => {
      const { field } = await openWithPicks();
      await keyDownAsync(field, "ArrowDown");
      await keyDownAsync(field, "Backspace");
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(marked()).toBe("Charlie");
      // An arrow key opens the list on its blue first row.
      await keyDownAsync(field, "ArrowDown");
      expect(field.getAttribute("aria-activedescendant")).toBe(
        screen.getByRole("option", { name: "Alpha" }).id,
      );
      await keyDownAsync(field, "Backspace");
      expect(chips()).toEqual(["Alpha", "Bravo"]);
      expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("moves the mark with ArrowLeft, clears it with ArrowRight, and removes the chip with Delete", async () => {
      const { field } = await openWithPicks();
      await keyDownAsync(field, "ArrowLeft");
      await keyDownAsync(field, "ArrowLeft");
      expect(marked()).toBe("Bravo");
      await keyDownAsync(field, "Delete");
      expect(chips()).toEqual(["Alpha", "Charlie"]);
      await keyDownAsync(field, "ArrowLeft");
      await keyDownAsync(field, "ArrowRight");
      expect(marked()).toBeUndefined();
      await keyDownAsync(field, "Delete");
      expect(chips()).toEqual(["Alpha", "Charlie"]);
    });

    it("replaces the marked chip with what's typed", async () => {
      const { field } = await openWithPicks();
      await keyDownAsync(field, "Backspace");
      await act(async () => void fireEvent.change(field, { target: { value: "ch" } }));
      expect(chips()).toEqual(["Alpha", "Bravo"]);
      expect(field.value).toBe("ch");
      expect(screen.getAllByRole("option")).toHaveLength(1);
    });

    it("keeps the picks while Backspace takes typed text, or is held", async () => {
      const { field } = await openWithPicks();
      await act(async () => void fireEvent.change(field, { target: { value: "ch" } }));
      await keyDownAsync(field, "Backspace");
      expect(marked()).toBeUndefined();
      await act(async () => void fireEvent.change(field, { target: { value: "" } }));
      await act(async () => void fireEvent.keyDown(field, { key: "Backspace", repeat: true }));
      expect(marked()).toBeUndefined();
      expect(chips()).toHaveLength(3);
    });

    // As in an input block's field: whoever clicks to search on isn't replacing the chip.
    it("drops the mark on a press in the field, so typing removes nothing", async () => {
      const { field } = await openWithPicks();
      await keyDownAsync(field, "Backspace");
      fireEvent.mouseDown(field);
      await clickAsync(field);
      expect(marked()).toBeUndefined();
      await act(async () => void fireEvent.change(field, { target: { value: "d" } }));
      expect(chips()).toEqual(["Alpha", "Bravo", "Charlie"]);
    });

    describe("and a press on a chip's x that leaves the focus in the field", () => {
      async function removeWithX(name: string) {
        const x = within(dialog()).getByRole("button", { name: `Remove ${name}` });
        fireEvent.mouseDown(x);
        await act(async () => void fireEvent.click(x, { detail: 1 }));
      }

      it("drops the mark on another chip, so the next Backspace only marks", async () => {
        const { field } = await openWithPicks();
        await keyDownAsync(field, "Backspace");
        await removeWithX("Alpha");
        expect(marked()).toBeUndefined();
        await keyDownAsync(field, "Backspace");
        expect(chips()).toEqual(["Bravo", "Charlie"]);
        expect(marked()).toBe("Charlie");
      });

      it("doesn't mark the removed chip again once it's picked again", async () => {
        const { field } = await openWithPicks();
        await keyDownAsync(field, "Backspace");
        await removeWithX("Charlie");
        await keyDownAsync(field, "ArrowDown");
        await clickAsync(screen.getByRole("option", { name: /Charlie/ }));
        expect(chips()).toEqual(["Alpha", "Bravo", "Charlie"]);
        expect(marked()).toBeUndefined();
      });
    });

    // Slack's removes every pick then, as tabbing back selects all that's in its field
    // (@dialog-mark-leave).
    it("drops the mark when the focus leaves the field", async () => {
      const { field } = await openWithPicks();
      await keyDownAsync(field, "Backspace");
      await act(async () => within(dialog()).getByRole("button", { name: "Cancel" }).focus());
      expect(marked()).toBeUndefined();
      await act(async () => field.focus());
      await keyDownAsync(field, "Backspace");
      expect(marked()).toBe("Charlie");
      expect(chips()).toHaveLength(3);
    });
  });

  // The row the arrow keys highlighted is the picked one: Tab on it still picks and closes.
  it("picks the keyboard-highlighted row on Tab", async () => {
    renderAccessory();
    await act(async () => fireEvent.click(trigger()));
    const field = within(dialog()).getByRole("combobox");
    await act(async () => fireEvent.focus(field));
    await keyDownAsync(field, "ArrowDown");
    await keyDownAsync(field, "ArrowDown");
    await keyDownAsync(field, "Tab");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(within(dialog()).getByText("Bravo")).toBeTruthy();
  });

  // `extra/payloads/accessory-multi-selects@pick-confirm-users`: the match of what's typed is gray,
  // and the first arrow key turns that row blue rather than moving on.
  it("grays the match of what's typed until an arrow key", async () => {
    renderAccessory();
    fireEvent.click(trigger());
    const field = within(dialog()).getByRole("combobox");
    fireEvent.click(field);
    fireEvent.change(field, { target: { value: "br" } });
    const bravo = screen.getByRole("option", { name: /Bravo/ });
    expect(bravo.hasAttribute("data-typed")).toBe(true);
    expect(field.getAttribute("aria-activedescendant")).toBeNull();
    await keyDownAsync(field, "ArrowDown");
    expect(field.getAttribute("aria-activedescendant")).toBe(bravo.id);
  });

  it("drops the greyed first row once a click picks", async () => {
    renderAccessory();
    fireEvent.click(trigger());
    const field = within(dialog()).getByRole("combobox");
    await act(async () => fireEvent.click(field));
    await act(async () => fireEvent.click(screen.getByRole("option", { name: /Bravo/ })));
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(document.querySelector("[data-typed]")).toBeNull();
    expect(screen.getByRole("listbox").textContent).not.toContain("Enter");
  });

  // `contexts/multi_static_select/accessory@open-pick-option-1`: the first row is grayed whichever
  // row was picked, once the pointer has left the list.
  it("grays the first row again when the pointer leaves the list after a click", async () => {
    renderAccessory();
    fireEvent.click(trigger());
    await pick("Bravo");
    const list = screen.getByRole("listbox");
    expect(within(list).queryByText("Enter")).toBeNull();
    await act(async () => void fireEvent.mouseLeave(list));
    expect(within(list).getByText("Enter").closest("[role=option]")).toBe(
      screen.getByRole("option", { name: /Alpha/ }),
    );
  });

  // Block Kit Builder, 28 December 2026: only a chip's button takes a pick away.
  it("keeps a picked option on another click on its row", async () => {
    renderAccessory();
    fireEvent.click(trigger());
    await pick("Bravo", "Bravo");
    expect(within(dialog()).getByRole("button", { name: "Remove Bravo" })).toBeTruthy();
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  // Block Kit Builder (`contexts/multi_static_select/accessory@open-pick-option-1`): a picked row
  // stays in the list, ticked, as in an input block's multi-select.
  it("ticks the picked rows", async () => {
    renderAccessory();
    fireEvent.click(trigger());
    await pick("Bravo");
    const ticked = screen
      .getAllByRole("option")
      .map((o) => [o.textContent, Boolean(o.querySelector(".sbk-select__check"))]);
    expect(ticked).toEqual([
      ["Alpha", false],
      ["Bravo", true],
      ["Charlie", false],
    ]);
  });

  // `contexts/multi_static_select/accessory@open-hover-option-1` (recaptured December 2026): the
  // pointer on a row makes it the active, blue one.
  it("highlights a hovered row", async () => {
    renderAccessory();
    fireEvent.click(trigger());
    const field = within(dialog()).getByRole("combobox");
    await act(async () => fireEvent.click(field));
    const bravo = screen.getByRole("option", { name: "Bravo" });
    await act(async () => {
      fireEvent.mouseEnter(bravo);
      fireEvent.mouseMove(bravo);
    });
    expect(bravo.hasAttribute("data-active")).toBe(true);
    expect(field.getAttribute("aria-activedescendant")).toBe(bravo.id);
    expect(document.querySelector("[data-typed]")).toBeNull();
  });
});

// Captured in Block Kit Builder (`contexts/multi_static_select/accessory@dialog`,
// `contexts/multi_users_select/accessory@dialog`, `catalog/section/multi-conversations-select@dialog`):
// the dialog is titled with the select's placeholder, and the users and conversations multi-selects
// open it as section accessories too.
describe("the selection dialog's title", () => {
  it("is the select's placeholder", () => {
    renderAccessory({ placeholder: plain("Select items") });
    fireEvent.click(trigger("Select items"));
    expect(screen.getByRole("dialog", { name: "Select items" })).toBeTruthy();
  });

  // `extra/fidelity/multi-conversations-select/long-content`: the button cuts a long placeholder to
  // 30 characters; the dialog's title keeps all of it.
  it("keeps a long placeholder whole, where the button cuts it", () => {
    const long = "This sentence is here to make the text long enough to wrap onto several lines";
    renderAccessory({ placeholder: plain(long) });
    fireEvent.click(trigger("This sentence is here to make…"));
    expect(screen.getByRole("dialog", { name: long })).toBeTruthy();
  });
});

function renderDirectoryAccessory(type: string, placeholder: string, onAction = vi.fn()) {
  render(
    <BlockKitProvider onAction={onAction}>
      <Message
        blocks={
          [
            {
              type: "section",
              block_id: "b1",
              text: { type: "mrkdwn", text: "Pick some" },
              accessory: { type, action_id: "a1", placeholder: plain(placeholder) },
            },
          ] as never
        }
      />
    </BlockKitProvider>,
  );
  return onAction;
}

describe.each([
  ["multi_users_select", "Select users", "selected_users", "U123"],
  ["multi_conversations_select", "Select conversations", "selected_conversations", "C123"],
  ["multi_channels_select", "Select channels", "selected_channels", "C456"],
])("a %s section accessory", (type, placeholder, field, id) => {
  it("opens the selection dialog and sends the typed ids on Confirm", async () => {
    const onAction = renderDirectoryAccessory(type, placeholder);
    fireEvent.click(trigger(placeholder));
    const box = screen.getByRole("dialog", { name: placeholder });
    const input = within(box).getByRole("combobox");
    fireEvent.change(input, { target: { value: id } });
    await keyDownAsync(input, "Enter");
    expect(onAction).not.toHaveBeenCalled();
    await clickAsync(within(box).getByRole("button", { name: "Confirm" }));
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ type, action_id: "a1", block_id: "b1", [field]: [id] }),
      expect.anything(),
    );
    expect(trigger("1 selected")).toBeTruthy();
  });
});

describe("a multi_users_select section accessory's list", () => {
  function openWithPeople() {
    render(
      <BlockKitProvider
        resolvers={{
          directory: () => [
            { type: "user", id: "U01", name: "ada", realName: "Ada Lovelace", presence: "active" },
            { type: "user", id: "U02", name: "grace", realName: "Grace Hopper" },
          ],
        }}
      >
        <Message
          blocks={
            [
              {
                type: "section",
                text: { type: "mrkdwn", text: "Pick some" },
                accessory: { type: "multi_users_select", placeholder: plain("Select users") },
              },
            ] as never
          }
        />
      </BlockKitProvider>,
    );
    fireEvent.click(trigger("Select users"));
    const input = within(screen.getByRole("dialog")).getByRole("combobox");
    fireEvent.click(input);
    return input;
  }
  const rows = () => screen.queryAllByRole("option").map((row) => row.textContent);

  // What each key leaves picked, and whether the list is still open, in every state the field can be
  // in. Tab only ever adds a pick; `stays` says it keeps the focus in the field, as in Slack's
  // recording of a pick (accessory@dialog-find-user-tab). A key that picks closes the list
  // (accessory@dialog-pick-user), so pressing it again changes nothing.
  type Input = HTMLElement;
  const type = (value: string) => (input: Input) => fireEvent.change(input, { target: { value } });
  const press =
    (...keys: string[]) =>
    async (input: Input) => {
      for (const key of keys) await keyDownAsync(input, key);
    };
  const then =
    (...steps: ((input: Input) => unknown)[]) =>
    async (input: Input) => {
      for (const step of steps) await step(input);
    };
  const click = (name: RegExp) => () => clickAsync(screen.getByRole("option", { name }));
  const leave = () => act(async () => void fireEvent.mouseLeave(screen.getByRole("listbox")));
  const STATES: {
    state: string;
    reach: (input: Input) => unknown;
    before: string[];
    tab: { picked: string[]; stays: boolean };
    enter: string[];
  }[] = [
    {
      state: "open, nothing typed, on the gray first row",
      reach: () => {},
      before: [],
      tab: { picked: ["ada"], stays: true },
      enter: ["ada"],
    },
    {
      state: "open, on the match of what's typed",
      reach: type("gr"),
      before: [],
      tab: { picked: ["grace"], stays: true },
      enter: ["grace"],
    },
    {
      state: "open, on a row the arrow keys reached",
      reach: press("ArrowDown", "ArrowDown"),
      before: [],
      tab: { picked: ["grace"], stays: true },
      enter: ["grace"],
    },
    {
      state: "open, nothing matching what's typed",
      reach: type("U99"),
      before: [],
      tab: { picked: [], stays: false },
      enter: ["U99"],
    },
    {
      state: "open, on a match that is already picked",
      reach: then(click(/ada/), type("ada")),
      before: ["ada"],
      tab: { picked: ["ada"], stays: false },
      enter: ["ada"],
    },
    {
      state: "open, on an already picked row the arrow keys reached",
      reach: then(click(/ada/), press("ArrowDown")),
      before: ["ada"],
      tab: { picked: ["ada"], stays: false },
      enter: ["ada"],
    },
    {
      state: "open, just picked with a click",
      reach: click(/ada/),
      before: ["ada"],
      tab: { picked: ["ada"], stays: false },
      enter: ["ada"],
    },
    {
      state: "open, on the gray first row the pointer left behind, already picked",
      reach: then(click(/ada/), leave),
      before: ["ada"],
      tab: { picked: ["ada"], stays: false },
      enter: ["ada"],
    },
    {
      state: "open, on the gray first row the pointer left behind, not picked yet",
      reach: then(click(/grace/), leave),
      before: ["grace"],
      tab: { picked: ["grace", "ada"], stays: true },
      enter: ["grace", "ada"],
    },
    {
      state: "open, the match of what's typed just picked with a click",
      reach: then(type("gr"), click(/grace/)),
      before: ["grace"],
      tab: { picked: ["grace"], stays: false },
      enter: ["grace"],
    },
    {
      state: "open, past the only match of what's typed",
      reach: then(type("gr"), press("ArrowDown", "ArrowDown")),
      before: [],
      tab: { picked: [], stays: false },
      enter: [],
    },
    {
      state: "just picked with Enter after typing",
      reach: then(type("ada"), press("Enter")),
      before: ["ada"],
      tab: { picked: ["ada"], stays: false },
      enter: ["ada"],
    },
    {
      state: "just picked with Enter after an arrow key",
      reach: press("ArrowDown", "Enter"),
      before: ["ada"],
      tab: { picked: ["ada"], stays: false },
      enter: ["ada"],
    },
    {
      state: "just picked with Tab",
      reach: then(type("ada"), press("Tab")),
      before: ["ada"],
      tab: { picked: ["ada"], stays: false },
      enter: ["ada"],
    },
    {
      state: "closed, nothing picked",
      reach: (input) => {
        input.focus();
        fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
      },
      before: [],
      tab: { picked: [], stays: false },
      enter: [],
    },
    {
      state: "typing again after a pick closed the list",
      reach: then(type("ada"), press("Enter"), type("gr")),
      before: ["ada"],
      tab: { picked: ["ada", "grace"], stays: true },
      enter: ["ada", "grace"],
    },
    {
      state: "typing a picked name again after a pick closed the list",
      reach: then(type("ada"), press("Tab"), type("ada")),
      before: ["ada"],
      tab: { picked: ["ada"], stays: false },
      enter: ["ada"],
    },
  ];
  const picked = () =>
    screen
      .queryAllByRole("button", { name: /^Remove / })
      .map((button) => button.getAttribute("aria-label")!.replace("Remove ", ""));

  describe.each(STATES)("$state", ({ reach, before, tab, enter }) => {
    const arrive = async () => {
      const input = openWithPeople();
      await reach(input);
      expect(picked()).toEqual(before);
      return input;
    };

    it("Tab", async () => {
      const input = await arrive();
      // A Tab the field handles is canceled, so the focus stays there.
      let moves = true;
      await act(async () => void (moves = fireEvent.keyDown(input, { key: "Tab" })));
      expect({ picked: picked(), stays: !moves }).toEqual(tab);
      expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("Enter", async () => {
      const input = await arrive();
      await keyDownAsync(input, "Enter");
      expect(picked()).toEqual(enter);
    });

    it("Escape", async () => {
      const input = await arrive();
      // An open list goes first.
      if (screen.queryByRole("listbox")) await keyDownAsync(input, "Escape");
      await keyDownAsync(input, "Escape");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(
        trigger(before.length > 0 ? `${before.length} selected` : "Select users"),
      ).toBeTruthy();
    });
  });

  it("shows a person's presence and full name", () => {
    openWithPeople();
    const ada = screen.getByRole("option", { name: /Ada Lovelace/ });
    expect(within(ada).getByRole("img", { name: "Active" })).toBeTruthy();
  });

  it("finds a person by their name or full name", () => {
    const input = openWithPeople();
    fireEvent.change(input, { target: { value: "hopper" } });
    expect(rows()).toEqual(["graceGrace HopperEnter"]);
    fireEvent.change(input, { target: { value: "ada" } });
    expect(rows()).toEqual(["adaAda LovelaceEnter"]);
  });
});

describe.each([
  ["multi_conversations_select", "Select conversations", "initial_conversations"],
  ["multi_channels_select", "Select channels", "initial_channels"],
])("a %s section accessory's dialog", (type, placeholder, initial) => {
  function renderWith(resolvers?: { channel: (id: string) => string | undefined }) {
    render(
      <BlockKitProvider resolvers={resolvers}>
        <Message
          blocks={
            [
              {
                type: "section",
                block_id: "b1",
                text: { type: "mrkdwn", text: "Pick some" },
                accessory: {
                  type,
                  action_id: "a1",
                  placeholder: plain(placeholder),
                  [initial]: ["C0123456789"],
                },
              },
            ] as never
          }
        />
      </BlockKitProvider>,
    );
    fireEvent.click(trigger("1 selected"));
    return screen.getByRole("dialog", { name: placeholder });
  }

  it("draws a conversation it can't resolve as a Private channel pill, not its ID", () => {
    const box = renderWith();
    expect(within(box).getByText("Private channel")).toBeTruthy();
    expect(within(box).queryByText("C0123456789")).toBeNull();
  });

  it("draws a resolved conversation by its name", () => {
    const box = renderWith({ channel: (id) => (id === "C0123456789" ? "general" : undefined) });
    expect(within(box).getByText("general")).toBeTruthy();
    expect(within(box).queryByText("Private channel")).toBeNull();
  });
});
