import type { AnyBlock, PlainTextOption } from "@slack/types";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useLayoutEffect, useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider, type DirectoryEntry, type StateValues } from "../context";
import { Message } from "../Message";
import { cssRule } from "../cssRule";
import { Modal } from "../surfaces/Modal";
import { InputBlockContext } from "./inputBlockContext";
import { Select, type SelectElement } from "./Select";
import { clickAsync, keyDownAsync } from "./test-utils";

afterEach(cleanup);

function opt(value: string, text: string): PlainTextOption {
  return { value, text: { type: "plain_text", text } } as unknown as PlainTextOption;
}

/** The option as Slack sends it back in an action: its plain_text gains `emoji: true`. */
function sent(value: string, text: string) {
  return { value, text: { type: "plain_text", text, emoji: true } };
}
describe("<Select> static_select", () => {
  // Block Kit Builder: `extra/modal/form@open` opens a static select that sets no placeholder, and
  // Slack's field reads "Pick an option".
  it("defaults the placeholder to 'Pick an option' when none is specified", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              type: "static_select",
              action_id: "a1",
              options: [opt("a", "A"), opt("b", "B")],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByRole("combobox").getAttribute("placeholder")).toBe("Pick an option");
  });

  it("reports initial_option as selected_option on mount", () => {
    let state: StateValues = {};
    render(
      <BlockKitProvider onStateChange={(s) => (state = s)}>
        <Select
          element={
            {
              type: "static_select",
              action_id: "a1",
              options: [opt("a", "A"), opt("b", "B")],
              initial_option: opt("a", "A"),
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(state.b1?.a1).toEqual({ type: "static_select", selected_option: sent("a", "A") });
  });

  // Block Kit Builder, 15 November 2026 (extra/fidelity/static-select/mixed@open): a click opens a
  // grouped list with its chosen row highlighted, as a plain list does.
  it("highlights a clicked-open grouped list's chosen row, and the keyboard moves on from it", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              type: "static_select",
              action_id: "a1",
              option_groups: [
                {
                  label: { type: "plain_text", text: "One" },
                  options: [opt("a", "A"), opt("b", "B")],
                },
                { label: { type: "plain_text", text: "Two" }, options: [opt("c", "C")] },
              ],
              initial_option: opt("a", "A"),
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const input = screen.getByRole("combobox");
    fireEvent.click(input, { detail: 1 });
    const row = (text: string) => screen.getByText(text).closest('[role="option"]')!;
    expect(row("A").getAttribute("aria-selected")).toBe("true");
    expect(row("A").hasAttribute("data-active")).toBe(true);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(row("B").hasAttribute("data-active")).toBe(true);
  });

  it("opens the menu, selects an option, and dispatches selected_option", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Select
          element={
            {
              type: "static_select",
              action_id: "a1",
              placeholder: { type: "plain_text", text: "Choose" },
              options: [opt("a", "A"), opt("b", "B")],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const input = screen.getByRole("combobox") as HTMLInputElement;
    expect(input.getAttribute("placeholder")).toBe("Choose");
    fireEvent.click(input);
    await clickAsync(screen.getByText("B"));
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "static_select",
        action_id: "a1",
        block_id: "b1",
        selected_option: sent("b", "B"),
      }),
      expect.anything(),
    );
    expect(input.value).toBe("B");
    // The menu closes after a pick.
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("shows the chosen option in an overlay over the field, hidden while typing", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              type: "static_select",
              action_id: "a1",
              options: [opt("a", "A"), opt("b", "B")],
              initial_option: opt("b", "B"),
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const overlay = () => document.querySelector(".sbk-select__content");
    expect(overlay()?.textContent).toBe("B");
    expect(overlay()?.getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(screen.getByRole("combobox"));
    expect(overlay()).toBeNull();
  });

  it("filters the options by what's typed into the field, with no separate search box", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              type: "static_select",
              action_id: "a1",
              // More than 8 options used to add a search box above the list.
              options: "ABCDEFGHIJ".split("").map((l) => opt(l.toLowerCase(), `Option ${l}`)),
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const input = screen.getByRole("combobox");
    fireEvent.click(input);
    expect(screen.queryByPlaceholderText("Search options")).toBeNull();
    fireEvent.change(input, { target: { value: "option c" } });
    expect(
      screen
        .getAllByRole("option")
        .map((o) => o.querySelector(".sbk-select__option-text")?.textContent),
    ).toEqual(["Option C"]);
    expect(screen.getByText("Option C").closest("[data-active]")).toBeTruthy();
  });

  it("picks the highlighted option with Enter after typing", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Select
          element={
            {
              type: "static_select",
              action_id: "a1",
              options: [opt("a", "Apple"), opt("b", "Banana"), opt("c", "Cherry")],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const input = screen.getByRole("combobox");
    fireEvent.click(input);
    // Slack matches the start of a word, so "ban" (not "an") finds Banana.
    fireEvent.change(input, { target: { value: "ban" } });
    await keyDownAsync(input, "Enter");
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ selected_option: sent("b", "Banana") }),
      expect.anything(),
    );
  });

  it("dispatches selected_options (plural) for multi_static_select", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Select
          element={
            {
              type: "multi_static_select",
              action_id: "a1",
              options: [opt("a", "A"), opt("b", "B")],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    fireEvent.click(screen.getByRole("combobox"));
    await clickAsync(screen.getByText("A"));
    expect(onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ selected_options: [sent("a", "A")] }),
      expect.anything(),
    );
    // A click pick closes the list, as Slack does.
    fireEvent.click(screen.getByRole("combobox"));
    await clickAsync(screen.getByText("B"));
    expect(onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ selected_options: [sent("a", "A"), sent("b", "B")] }),
      expect.anything(),
    );
  });
});

describe("<Select> single static select picks", () => {
  it("keeps focus on the field after a click pick, so its focus ring stays", async () => {
    render(
      <Select
        element={
          {
            type: "static_select",
            action_id: "a1",
            options: [opt("a", "A"), opt("b", "B")],
          } as unknown as SelectElement
        }
        blockId="b1"
      />,
    );
    const field = screen.getByRole("combobox");
    fireEvent.click(field);
    await clickAsync(screen.getByRole("option", { name: "B" }));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(field);
  });
});

describe("<Select> multi-select keyboard focus", () => {
  const element = {
    type: "multi_static_select",
    action_id: "a1",
    options: [opt("a", "A"), opt("b", "B")],
  } as unknown as SelectElement;

  function renderIn(inInput: boolean) {
    render(
      <InputBlockContext.Provider value={inInput}>
        <button type="button">Before</button>
        <Select element={element} blockId="b1" />
      </InputBlockContext.Provider>,
    );
    const trigger = screen.getByRole("combobox");
    // Tabbing in: keyboard focus, from the element before it.
    const before = screen.getByRole("button", { name: "Before" });
    Object.defineProperty(trigger, "matches", {
      value: (selector: string) =>
        selector === ":focus-visible" || Element.prototype.matches.call(trigger, selector),
    });
    fireEvent.focus(trigger, { relatedTarget: before });
    return trigger;
  }

  // catalog/input/multi-users-select@focus-field-1 (28 December 2026).
  it("opens its list on a gray first row with an Enter key when tabbed into in an input block", () => {
    renderIn(true);
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(document.querySelector("[data-typed]")?.textContent).toBe("AEnter");
  });

  it("stays closed when tabbed into outside an input block", () => {
    renderIn(false);
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

describe("<Select> multi-select picks", () => {
  const element = {
    type: "multi_static_select",
    action_id: "a1",
    options: [opt("a", "A"), opt("b", "B")],
  } as unknown as SelectElement;

  const long = {
    type: "multi_static_select",
    action_id: "a1",
    options: [opt("a", "Alpha"), opt("b", "Bravo"), opt("c", "Charlie")],
  } as unknown as SelectElement;

  function renderOn(surface: "message" | "modal" | "home", select: SelectElement = long) {
    const onAction = vi.fn();
    render(
      <BlockKitProvider surface={surface} onAction={onAction}>
        <InputBlockContext.Provider value={true}>
          <Select element={select} blockId="b1" />
        </InputBlockContext.Provider>
      </BlockKitProvider>,
    );
    const field = screen.getByRole("combobox") as HTMLInputElement;
    act(() => field.focus());
    return { field, onAction };
  }
  const chips = () =>
    screen.queryAllByRole("button", { name: /^Remove/ }).map((b) => b.getAttribute("aria-label"));
  const withTwoPicks = {
    ...long,
    initial_options: [opt("a", "Alpha"), opt("b", "Bravo")],
  } as unknown as SelectElement;
  /** The highlighted row, whose "Enter" key says it's the gray one; undefined without one. */
  const highlighted = () => document.querySelector("[data-active]")?.textContent;

  // extra/{input,modal,home}/multi-select-kinds@click-tab, @click-far, @enter and @tab (29 December
  // 2026): in a message the list stays open after any pick, back on its gray first row. In a modal and
  // on App Home a pick with a key closes it, and one with the mouse leaves it open with no row
  // highlighted.
  // The same goes for a block with dispatch_action on the other surfaces
  // (extra/{modal,home}/multi-select-dispatch).
  describe.each([
    ["in a message", "message", {}],
    ["in a modal's block with dispatch_action", "modal", { __dispatchAction: true }],
    ["in App Home's block with dispatch_action", "home", { __dispatchAction: true }],
  ] as const)("%s", (_, surface, dispatches) => {
    it.each([
      ["a click", () => clickAsync(screen.getByRole("option", { name: "Charlie" }))],
      ["Enter", (field: HTMLElement) => keyDownAsync(field, "Enter")],
      ["Tab", (field: HTMLElement) => keyDownAsync(field, "Tab")],
    ])("keeps the list open on its gray first row after a pick with %s", async (_by, pick) => {
      const { field, onAction } = renderOn(surface, { ...long, ...dispatches });
      fireEvent.mouseMove(screen.getByRole("option", { name: "Charlie" }));
      await pick(field);
      expect(chips()).toEqual(["Remove Charlie"]);
      expect(highlighted()).toBe("AlphaEnter");
      expect(document.activeElement).toBe(field);
      expect(onAction).toHaveBeenCalledTimes(1);
      await keyDownAsync(field, "ArrowDown");
      expect(highlighted()).toBe("Alpha");
    });

    // extra/{input,modal,home}/multi-select-backspace@backspace-dispatch, and @backspace in a message.
    it.each(["Backspace", "Delete"])("opens the list again after %s takes a chip", async (key) => {
      const { field, onAction } = renderOn(surface, { ...withTwoPicks, ...dispatches });
      await keyDownAsync(field, "Backspace");
      expect(screen.queryByRole("listbox")).toBeNull();
      await keyDownAsync(field, key);
      expect(chips()).toEqual(["Remove Alpha"]);
      expect(onAction).toHaveBeenCalledTimes(1);
      expect(screen.getAllByRole("option")).toHaveLength(3);
      expect(highlighted()).toBe("AlphaEnter");
      expect(document.activeElement).toBe(field);
    });

    // The same recordings: a modal doesn't open the list of a field left empty.
    it("does what Slack does with the list as Backspace takes the last chip", async () => {
      const { field } = renderOn(surface, { ...withTwoPicks, ...dispatches });
      for (let press = 0; press < 3; press++) await keyDownAsync(field, "Backspace");
      expect(chips()).toEqual([]);
      expect(!!screen.queryByRole("listbox")).toBe(surface !== "modal");
    });

    it("lists every option again after a pick from what's typed", async () => {
      const { field } = renderOn(surface, { ...long, ...dispatches });
      fireEvent.change(field, { target: { value: "ch" } });
      await keyDownAsync(field, "Enter");
      expect(field.value).toBe("");
      expect(screen.getAllByRole("option")).toHaveLength(3);
      expect(highlighted()).toBe("AlphaEnter");
    });

    it.each(["Enter", "Tab"])("picks once while %s is held", async (key) => {
      const { field, onAction } = renderOn(surface, { ...long, ...dispatches });
      fireEvent.mouseMove(screen.getByRole("option", { name: "Charlie" }));
      await keyDownAsync(field, key);
      await act(async () => void fireEvent.keyDown(field, { key, repeat: true }));
      expect(chips()).toEqual(["Remove Charlie"]);
      expect(onAction).toHaveBeenCalledTimes(1);
    });

    // Slack's Tab stays on the row it has just picked until Escape, which traps the keyboard.
    it("lets Tab move on once the gray row is picked", async () => {
      const { field } = renderOn(surface, { ...long, ...dispatches });
      expect(await keyDownAsync(field, "Tab")).toBe(false);
      expect(chips()).toEqual(["Remove Alpha"]);
      expect(await keyDownAsync(field, "Tab")).toBe(true);
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(chips()).toEqual(["Remove Alpha"]);
    });

    it("keeps the list open after Enter takes a typed ID", async () => {
      const { field } = renderOn(surface, {
        ...dispatches,
        type: "multi_users_select",
        action_id: "a1",
      } as unknown as SelectElement);
      fireEvent.change(field, { target: { value: "U0123456789" } });
      await keyDownAsync(field, "Enter");
      expect(chips()).toEqual(["Remove U0123456789"]);
      expect(field.getAttribute("aria-expanded")).toBe("true");
      expect(field.value).toBe("");
    });
  });

  describe.each(["modal", "home"] as const)("on the surface %s", (surface) => {
    // extra/{modal,home}/multi-select-backspace@backspace.
    it("leaves the list closed after Backspace takes a chip", async () => {
      const { field } = renderOn(surface, withTwoPicks);
      await keyDownAsync(field, "Backspace");
      await keyDownAsync(field, "Backspace");
      expect(chips()).toEqual(["Remove Alpha"]);
      expect(screen.queryByRole("listbox")).toBeNull();
    });

    it.each(["Enter", "Tab"])("closes the list after a pick with %s", async (key) => {
      const { field, onAction } = renderOn(surface);
      expect(await keyDownAsync(field, key)).toBe(false);
      expect(chips()).toEqual(["Remove Alpha"]);
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(document.activeElement).toBe(field);
      expect(onAction).toHaveBeenCalledTimes(1);
    });

    it("keeps the list open after a click pick, with no row highlighted", async () => {
      const { field } = renderOn(surface);
      const charlie = screen.getByRole("option", { name: "Charlie" });
      fireEvent.mouseMove(charlie);
      await clickAsync(charlie);
      expect(chips()).toEqual(["Remove Charlie"]);
      expect(screen.getAllByRole("option")).toHaveLength(3);
      expect(highlighted()).toBeUndefined();
      expect(document.activeElement).toBe(field);
      // So Tab picks nothing more.
      expect(await keyDownAsync(field, "Tab")).toBe(true);
      expect(chips()).toEqual(["Remove Charlie"]);
      expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("grays the first row after a click on a match of what's typed", async () => {
      const { field } = renderOn(surface);
      fireEvent.change(field, { target: { value: "ch" } });
      await clickAsync(screen.getByRole("option", { name: /Charlie/ }));
      expect(field.value).toBe("");
      expect(highlighted()).toBe("AlphaEnter");
    });

    it("closes the list after Enter takes a typed ID", async () => {
      const { field } = renderOn(surface, {
        type: "multi_users_select",
        action_id: "a1",
      } as unknown as SelectElement);
      fireEvent.change(field, { target: { value: "U0123456789" } });
      await keyDownAsync(field, "Enter");
      expect(chips()).toEqual(["Remove U0123456789"]);
      expect(screen.queryByRole("listbox")).toBeNull();
    });
  });

  // extra/{input,modal,home}/multi-select-kinds@click-elsewhere.
  describe.each(["message", "modal", "home"] as const)(
    "pressed again on the surface %s",
    (surface) => {
      const press = (target: Element) => {
        fireEvent.mouseDown(target);
        return clickAsync(target);
      };
      const pressed = {
        field: () => screen.getByRole("combobox"),
        "its padding": () => document.querySelector(".sbk-select__control")!,
      };

      it.each(["field", "its padding"] as const)(
        "closes its open list on %s, and opens it on the next press",
        async (where) => {
          const { field } = renderOn(surface);
          await clickAsync(screen.getByRole("option", { name: "Bravo" }));
          await press(pressed[where]());
          expect(screen.queryByRole("listbox")).toBeNull();
          expect(document.activeElement).toBe(field);
          await press(pressed[where]());
          expect(highlighted()).toBe("AlphaEnter");
        },
      );

      // A press released elsewhere sends no click, so nothing answers it.
      it("opens on a click without a press after a press released elsewhere and Escape", async () => {
        const { field } = renderOn(surface);
        fireEvent.mouseDown(field);
        await keyDownAsync(field, "Escape");
        await clickAsync(field);
        expect(screen.getByRole("listbox")).toBeTruthy();
      });

      it("keeps the list open while something is typed", async () => {
        const { field } = renderOn(surface);
        fireEvent.change(field, { target: { value: "br" } });
        await press(field);
        expect(screen.getAllByRole("option")).toHaveLength(1);
      });
    },
  );

  it("marks the field as enabled with aria-disabled, as Slack's does", () => {
    render(<Select element={element} blockId="b1" />);
    expect(screen.getByRole("combobox").getAttribute("aria-disabled")).toBe("false");
  });

  it("reopens on ArrowDown after an Enter pick, to pick another", async () => {
    render(<Select element={element} blockId="b1" />);
    const field = screen.getByRole("combobox");
    fireEvent.click(field);
    fireEvent.keyDown(field, { key: "ArrowDown" });
    await keyDownAsync(field, "Enter");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(screen.getByRole("option", { name: "A" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(field, { key: "End" });
    await keyDownAsync(field, "Enter");
    expect(screen.getByRole("button", { name: "Remove A" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove B" })).toBeTruthy();
  });

  // Block Kit Builder: `contexts/static_select/accessory@scroll-field-1` cycles Option 1, 2, 3,
  // nothing, Option 1; a menu wraps straight round, a select list stops on nothing first.
  it("passes through no highlighted option between the last option and the first", () => {
    render(<Select element={element} blockId="b1" />);
    const trigger = screen.getByRole("combobox");
    fireEvent.click(trigger);
    const count = screen.getAllByRole("option").length;
    const active = () => trigger.getAttribute("aria-activedescendant");
    for (let i = 0; i < count + 2; i++) fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const seen: (string | null)[] = [];
    for (let i = 0; i < count + 1; i++) {
      seen.push(active());
      fireEvent.keyDown(trigger, { key: "ArrowDown" });
    }
    expect(seen).toContain(null);
    expect(new Set(seen.filter(Boolean)).size).toBe(count);
  });
});

describe("<Select> users_select / channels_select", () => {
  it("uses selected_user as the field name for users_select", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Select
          element={{ type: "users_select", action_id: "a1" } as unknown as SelectElement}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    // Slack's users select is typed into; without a directory, an ID typed and entered is picked.
    const input = screen.getByRole("combobox");
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "U123" } });
    await keyDownAsync(input, "Enter");
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ type: "users_select", selected_user: "U123" }),
      expect.anything(),
    );
  });

  it("shows a 'Private channel' pill for an unresolved initial_channel", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              type: "channels_select",
              action_id: "a1",
              initial_channel: "C0UNKNOWN",
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByText("Private channel")).toBeTruthy();
  });

  it("prefixes the unresolved channel pill with a channel hash, like Slack", () => {
    const { container } = render(
      <BlockKitProvider>
        <Select
          element={
            {
              type: "channels_select",
              action_id: "a1",
              initial_channel: "C0UNKNOWN",
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(container.querySelector(".sbk-select__channel-hash")).toBeTruthy();
  });

  it("shows a loading skeleton, not the raw id, for an unresolved initial_user", () => {
    const { container } = render(
      <BlockKitProvider>
        <Select
          element={
            { type: "users_select", action_id: "a1", initial_user: "U0UNKNOWN" } as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.queryByText("U0UNKNOWN")).toBeNull();
    expect(container.querySelector(".sbk-select__skeleton")).toBeTruthy();
  });

  // Slack's c-missing_text--unknown while its lookup runs, --non-existent once it found nobody
  // (extra/fidelity/users-select/long-content@dark, multi-users-select/initial-value). As with a
  // mention, no `resolvers.user` counts as still looking.
  it.each(["users_select", "multi_users_select"])(
    "draws a person a %s looks up and doesn't find as an empty outline",
    (type) => {
      const element = {
        type,
        action_id: "a1",
        ...(type === "users_select" ? { initial_user: "U0" } : { initial_users: ["U0"] }),
      } as SelectElement;
      const drawn = () => container.querySelector('[aria-label="U0"]')!.className;
      const { container, rerender } = render(
        <BlockKitProvider>
          <Select element={element} blockId="b1" />
        </BlockKitProvider>,
      );
      expect(drawn()).not.toContain("--missing");
      rerender(
        <BlockKitProvider resolvers={{ user: () => undefined }}>
          <Select element={element} blockId="b1" />
        </BlockKitProvider>,
      );
      expect(drawn()).toContain("--missing");
    },
  );

  it("gives a screen reader the ID behind an unresolved initial_user, but never shows it", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              type: "users_select",
              action_id: "a1",
              initial_user: "U0UNKNOWN",
              placeholder: { type: "plain_text", text: "Pick someone" },
            } as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const field = screen.getByRole("combobox");
    expect(field).toHaveProperty("value", "U0UNKNOWN");
    expect(field.className).toContain("sbk-select__input--behind");
    fireEvent.click(field);
    expect(field).toHaveProperty("value", "");
    expect(field.getAttribute("placeholder")).toBe("Pick someone");
  });

  it("leaves an unresolved initial_conversation blank, like Slack", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              type: "conversations_select",
              action_id: "a1",
              placeholder: { type: "plain_text", text: "Pick one" },
              initial_conversation: "G0UNKNOWN",
            } as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.queryByText("Private channel")).toBeNull();
    expect(screen.queryByText("G0UNKNOWN")).toBeNull();
    expect(screen.queryByText("Pick one")).toBeNull();
  });

  it("shows the resolved label instead of the pill when a channel resolver knows the id", () => {
    render(
      <BlockKitProvider resolvers={{ channel: (id) => (id === "C1" ? "general" : undefined) }}>
        <Select
          element={
            {
              type: "channels_select",
              action_id: "a1",
              initial_channel: "C1",
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByText("general")).toBeTruthy();
    expect(screen.queryByText("Private channel")).toBeNull();
  });

  it("moves the highlight with the arrow keys and chooses it with Enter", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Select
          element={
            {
              type: "static_select",
              action_id: "a1",
              placeholder: { type: "plain_text", text: "Choose" },
              options: [opt("a", "A"), opt("b", "B"), opt("c", "C")],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const trigger = screen.getByRole("combobox");
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    // Opening highlights the first option; two more presses land on "C".
    expect(screen.getByText("A").closest("[data-active]:not([data-typed])")).toBeTruthy();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.getByText("C").closest("[data-active]")).toBeTruthy();
    fireEvent.keyDown(trigger, { key: "ArrowUp" });
    expect(screen.getByText("B").closest("[data-active]")).toBeTruthy();
    await keyDownAsync(trigger, "Enter");
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ selected_option: sent("b", "B") }),
      expect.anything(),
    );
  });

  it("closes on Escape and returns focus to the trigger", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              type: "static_select",
              action_id: "a1",
              placeholder: { type: "plain_text", text: "Choose" },
              options: [opt("a", "A")],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const trigger = screen.getByRole("combobox");
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
  });
});

/** A workspace directory with placeholder people and channels, as `resolvers.directory` returns. */
const DIRECTORY: DirectoryEntry[] = [
  { type: "user", id: "U01", name: "Ada", self: true, presence: "snoozed" },
  { type: "user", id: "U02", name: "Helper", badge: "AGENT", bot: true, presence: "active" },
  { type: "user", id: "U03", name: "grace", realName: "Grace Hopper", presence: "active" },
  { type: "channel", id: "C01", name: "design-reviews", private: true },
  { type: "channel", id: "C02", name: "general" },
];

function renderDirectory(type: string, onAction = vi.fn(), extra: object = {}) {
  const directory = (source: string) =>
    DIRECTORY.filter((e) =>
      source === "users" ? e.type === "user" : source === "channels" ? e.type === "channel" : true,
    );
  render(
    <BlockKitProvider onAction={onAction} resolvers={{ directory }}>
      <Select
        element={
          {
            type,
            action_id: "a1",
            placeholder: { type: "plain_text", text: "Pick" },
            ...extra,
          } as SelectElement
        }
        blockId="b1"
      />
    </BlockKitProvider>,
  );
  return onAction;
}

describe("<Select> users, conversations and channels from resolvers.directory", () => {
  it("is typed into like Slack's, with no search box in the list", () => {
    renderDirectory("users_select");
    fireEvent.click(screen.getByRole("combobox"));
    expect(screen.queryByPlaceholderText("Search users")).toBeNull();
    expect(screen.getAllByRole("option").length).toBe(3);
  });

  it("lays a person out as Slack does: avatar, bold name, (you), badge, presence, full name", () => {
    renderDirectory("users_select");
    fireEvent.click(screen.getByRole("combobox"));
    const [ada, helper, grace] = screen.getAllByRole("option");
    expect(ada!.querySelector(".sbk-select__avatar")).toBeTruthy();
    expect(ada!.querySelector(".sbk-select__member-name")?.textContent).toBe("Ada(you)");
    expect(ada!.querySelector(".sbk-select__presence")?.getAttribute("aria-label")).toBe(
      "Active, notifications snoozed",
    );
    expect(helper!.querySelector(".sbk-select__member-badge")?.textContent).toBe("AGENT");
    expect(grace!.querySelector(".sbk-select__member-secondary")?.textContent).toBe("Grace Hopper");
  });

  // contexts/users_select/actions@open: Slack names an away member's ring "Away", and its snoozed
  // variant "Away, notifications snoozed".
  it("names an away member's presence as Slack does, snoozed or not", () => {
    const directory = (): DirectoryEntry[] => [
      { type: "user", id: "U01", name: "Ada", presence: "away" },
      { type: "user", id: "U02", name: "Grace", presence: "away_snoozed" },
    ];
    render(
      <BlockKitProvider resolvers={{ directory }}>
        <Select element={{ type: "users_select", action_id: "a1" } as SelectElement} blockId="b1" />
      </BlockKitProvider>,
    );
    fireEvent.click(screen.getByRole("combobox"));
    const [ada, grace] = screen.getAllByRole("option");
    expect(within(ada!).getByRole("img", { name: "Away" })).toBeTruthy();
    expect(within(grace!).getByRole("img", { name: "Away, notifications snoozed" })).toBeTruthy();
  });

  it("marks a private channel with the lock and a public one with #", () => {
    renderDirectory("channels_select");
    fireEvent.click(screen.getByRole("combobox"));
    const [locked, open] = screen.getAllByRole("option");
    expect(locked!.querySelector(".sbk-select__channel-icon")?.getAttribute("data-icon")).toBe(
      "lock",
    );
    expect(open!.querySelector(".sbk-select__channel-icon")?.getAttribute("data-icon")).toBe(
      "hash",
    );
  });

  it("lists people, then channels, in a conversations select", () => {
    renderDirectory("conversations_select");
    fireEvent.click(screen.getByRole("combobox"));
    expect(
      screen
        .getAllByRole("option")
        .map((o) => o.querySelector(".sbk-select__member-name")?.textContent),
    ).toEqual(["Ada(you)", "HelperAGENT", "grace", "design-reviews", "general"]);
  });

  it("lists only the kinds of conversation filter.include names", () => {
    renderDirectory("conversations_select", vi.fn(), { filter: { include: ["private"] } });
    fireEvent.click(screen.getByRole("combobox"));
    expect(
      screen
        .getAllByRole("option")
        .map((o) => o.querySelector(".sbk-select__member-name")?.textContent),
    ).toEqual(["design-reviews"]);
  });

  it("leaves out bots when filter.exclude_bot_users is set", () => {
    renderDirectory("conversations_select", vi.fn(), { filter: { exclude_bot_users: true } });
    fireEvent.click(screen.getByRole("combobox"));
    expect(
      screen
        .getAllByRole("option")
        .map((o) => o.querySelector(".sbk-select__member-name")?.textContent),
    ).toEqual(["Ada(you)", "grace", "design-reviews", "general"]);
  });

  it("lists a chosen conversation the directory doesn't have first, selected", () => {
    renderDirectory("conversations_select", vi.fn(), { initial_conversation: "G0123456789" });
    fireEvent.click(screen.getByRole("combobox"));
    const options = screen.getAllByRole("option");
    expect(options.length).toBe(DIRECTORY.length + 1);
    expect(options[0]!.getAttribute("aria-selected")).toBe("true");
    expect(options[0]!.textContent).toBe("");
    expect(options[1]!.querySelector(".sbk-select__member-name")?.textContent).toBe("Ada(you)");
  });

  it("draws a chosen person in the field as the list row does", () => {
    renderDirectory("users_select", vi.fn(), { initial_user: "U03" });
    const content = document.querySelector(".sbk-select__content-entity");
    expect(content?.querySelector(".sbk-select__avatar")).toBeTruthy();
    expect(content?.querySelector("strong")?.textContent).toBe("grace");
    expect(content?.querySelector(".sbk-select__member-secondary")?.textContent).toBe(
      "Grace Hopper",
    );
  });

  it("keeps (you) in a users select's field, as Slack does once it has looked the user up", () => {
    // catalog/section/users-select@pick+dark
    renderDirectory("users_select", vi.fn(), { initial_user: "U01" });
    const content = document.querySelector(".sbk-select__content-entity");
    expect(content?.querySelector("strong")?.textContent).toBe("Ada(you)");
  });

  it("keeps (you) in a conversations select's field, as Slack does", () => {
    renderDirectory("conversations_select", vi.fn(), { initial_conversation: "U01" });
    const content = document.querySelector(".sbk-select__content-entity");
    expect(content?.querySelector(".sbk-select__member-you")?.textContent).toBe("(you)");
  });

  it("draws a channels select's chosen channel at the field's edge, without a person's inset", () => {
    renderDirectory("channels_select", vi.fn(), { initial_channel: "C01" });
    const content = document.querySelector(".sbk-select__content-entity");
    expect(content?.classList.contains("sbk-select__content-entity--channel")).toBe(true);
  });

  it("gives a chosen person's chip an avatar, and a channel's its hash or lock", () => {
    renderDirectory("multi_conversations_select", vi.fn(), {
      initial_conversations: ["U03", "C01", "C02"],
    });
    const chips = [...document.querySelectorAll(".sbk-select__chip")];
    expect(chips.map((c) => c.querySelector(".sbk-select__chip-text")?.textContent)).toEqual([
      "grace",
      "design-reviews",
      "general",
    ]);
    expect(chips[0]!.querySelector(".sbk-select__chip-avatar")).toBeTruthy();
    expect(chips[0]!.querySelector("strong")?.textContent).toBe("grace");
    expect(chips.slice(1).map((c) => c.querySelector("svg")?.getAttribute("data-icon"))).toEqual([
      "lock",
      "hash",
    ]);
  });

  it("keeps (you) in the signed-in user's chip, as Slack does", () => {
    // catalog/input/multi-users-select@pick
    renderDirectory("multi_users_select", vi.fn(), { initial_users: ["U01"] });
    const chip = document.querySelector(".sbk-select__chip");
    expect(chip?.querySelector("strong")?.textContent).toBe("Ada(you)");
  });

  it("lists a chosen person from the directory in place", () => {
    renderDirectory("users_select", vi.fn(), { initial_user: "U03" });
    fireEvent.click(screen.getByRole("combobox"));
    const options = screen.getAllByRole("option");
    expect(options.length).toBe(3);
    expect(options[2]!.getAttribute("aria-selected")).toBe("true");
  });

  it("draws a chosen person it can't resolve as a skeleton chip, not the raw ID", () => {
    renderDirectory("multi_users_select", vi.fn(), { initial_users: ["U0UNKNOWN", "U03"] });
    expect(screen.queryByText("U0UNKNOWN")).toBeNull();
    const skeleton = screen.getByRole("img", { name: "U0UNKNOWN" });
    expect(skeleton.className).toContain("sbk-select__chip-skeleton");
    expect(skeleton.querySelector(".sbk-select__chip-skeleton-avatar")).toBeTruthy();
    expect(skeleton.querySelector(".sbk-select__chip-skeleton-name")).toBeTruthy();
  });

  it("lists only the directory when open, with no group repeating the chosen people", () => {
    renderDirectory("multi_users_select", vi.fn(), { initial_users: ["U0UNKNOWN", "U03"] });
    fireEvent.click(screen.getByRole("combobox"));
    expect(screen.queryByText("Selected")).toBeNull();
    expect(document.querySelector(".sbk-select__group-label")).toBeNull();
    expect(screen.getAllByRole("option").length).toBe(3);
  });

  it("filters by the start of a word in the name or full name", () => {
    renderDirectory("users_select");
    const input = screen.getByRole("combobox");
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "hop" } });
    expect(
      screen
        .getAllByRole("option")
        .map((o) => o.querySelector(".sbk-select__member-name")?.textContent),
    ).toEqual(["grace"]);
  });

  it("sends the picked person's ID and shows the name in the field", async () => {
    const onAction = renderDirectory("users_select");
    fireEvent.click(screen.getByRole("combobox"));
    await clickAsync(screen.getAllByRole("option")[2]!);
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ type: "users_select", selected_user: "U03" }),
      expect.anything(),
    );
    expect(document.querySelector(".sbk-select__content-text strong")?.textContent).toBe("grace");
  });
});

describe("<Select> external selects without onOptions", () => {
  const typed = { text: { type: "plain_text", text: "PROJ-7", emoji: true }, value: "PROJ-7" };

  it.each([
    ["external_select", { selected_option: typed }],
    ["multi_external_select", { selected_options: [typed] }],
  ])("%s sends the value typed as an option", async (type, sent) => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Select element={{ type, action_id: "issue" } as never} blockId="b" />
      </BlockKitProvider>,
    );
    const field = screen.getByRole("combobox");
    fireEvent.click(field);
    fireEvent.change(field, { target: { value: "PROJ-7" } });
    await keyDownAsync(field, "Enter");
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining(sent), expect.anything());
    expect(onAction.mock.lastCall?.[1].state.b.issue).toMatchObject(sent);
  });
});

describe("<Select> external_select with onOptions", () => {
  const element = {
    type: "external_select",
    action_id: "fruit",
    placeholder: { type: "plain_text", text: "Pick a fruit" },
    min_query_length: 2,
  } as unknown as SelectElement;
  const actionsBlock = [
    { type: "actions", elements: [{ ...element, min_query_length: 0 }] },
  ] as unknown as AnyBlock[];

  it("sends a block_suggestion once the query reaches min_query_length, then offers the options", async () => {
    const onOptions = vi.fn(({ value }: { value: string }) => ({
      options: ["Apple", "Apricot", "Banana"]
        .filter((f) => f.toLowerCase().startsWith(value.toLowerCase()))
        .map((f) => opt(f.toLowerCase(), f)),
    }));
    const onAction = vi.fn();
    render(
      <BlockKitProvider onOptions={onOptions as never} onAction={onAction}>
        <Message
          blocks={
            [
              {
                type: "section",
                block_id: "b1",
                text: { type: "mrkdwn", text: "Fruit" },
                accessory: element,
              },
            ] as never
          }
        />
      </BlockKitProvider>,
    );

    const search = screen.getByRole("combobox", { name: /Pick a fruit/ });
    fireEvent.click(search);
    fireEvent.change(search, { target: { value: "a" } });
    await new Promise((r) => setTimeout(r, 300));
    expect(onOptions).not.toHaveBeenCalled();

    fireEvent.change(search, { target: { value: "ap" } });
    await vi.waitFor(() => expect(screen.getByRole("option", { name: "Apricot" })).toBeTruthy());
    expect(onOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "block_suggestion",
        action_id: "fruit",
        block_id: "b1",
        value: "ap",
        container: expect.objectContaining({ type: "message" }),
      }),
    );
    expect(screen.queryByRole("option", { name: "Banana" })).toBeNull();

    await clickAsync(screen.getByRole("option", { name: "Apricot" }));
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ action_id: "fruit", selected_option: sent("apricot", "Apricot") }),
      expect.anything(),
    );
  });

  // The rows of the last answer stay until the app sends the next one.
  it.each([
    ["external_select", "Enter"],
    ["multi_external_select", "Enter"],
  ])(
    "picks nothing in an %s with %s while its options answer an older query",
    async (type, key) => {
      vi.useFakeTimers();
      try {
        const answers: ((names: string[]) => void)[] = [];
        const onAction = vi.fn();
        render(
          <BlockKitProvider
            onAction={onAction}
            onOptions={() =>
              new Promise((resolve) => {
                answers.push((names) =>
                  resolve({ options: names.map((name) => opt(name.toLowerCase(), name)) } as never),
                );
              })
            }
          >
            <Message
              blocks={
                [
                  { type: "actions", elements: [{ ...element, type, min_query_length: 0 }] },
                ] as never
              }
            />
          </BlockKitProvider>,
        );
        const names = () => screen.getAllByRole("option").map((o) => o.textContent);
        const input = screen.getByRole("combobox");
        fireEvent.click(input);
        await act(() => vi.runAllTimersAsync());
        await act(async () => answers.shift()!(["Alpha", "Bravo", "Charlie"]));
        fireEvent.change(input, { target: { value: "br" } });
        expect(names()[0]).toContain("Alpha");

        // Right away, and once the app has been asked but hasn't answered. The list stays open.
        await keyDownAsync(input, key);
        await act(() => vi.runAllTimersAsync());
        expect(answers).toHaveLength(1);
        await keyDownAsync(input, key);
        expect(onAction).not.toHaveBeenCalled();

        await act(async () => answers.shift()!(["Bravo"]));
        await keyDownAsync(input, key);
        expect(onAction).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(onAction.mock.calls[0]![0])).toContain('"bravo"');
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("lets Tab leave a multi-select whose options answer an older query", async () => {
    vi.useFakeTimers();
    try {
      const answers: ((names: string[]) => void)[] = [];
      const onAction = vi.fn();
      render(
        <BlockKitProvider
          onAction={onAction}
          onOptions={() =>
            new Promise((resolve) => {
              answers.push((names) =>
                resolve({ options: names.map((name) => opt(name.toLowerCase(), name)) } as never),
              );
            })
          }
        >
          <Message
            blocks={
              [
                {
                  type: "input",
                  dispatch_action: true,
                  label: { type: "plain_text", text: "Fruit" },
                  element: { ...element, type: "multi_external_select", min_query_length: 0 },
                },
              ] as never
            }
          />
        </BlockKitProvider>,
      );
      const input = screen.getByRole("combobox");
      fireEvent.click(input);
      await act(() => vi.runAllTimersAsync());
      await act(async () => answers.shift()!(["Alpha", "Bravo", "Charlie"]));
      fireEvent.change(input, { target: { value: "br" } });
      expect(screen.getAllByRole("option")[0]!.textContent).toContain("Alpha");

      // Held back, Tab would keep the focus in the field though it picked nothing.
      expect(await keyDownAsync(input, "Tab")).toBe(true);
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(onAction).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks once per query even when an inline onOptions re-renders the parent", async () => {
    const calls: string[] = [];
    function Host() {
      const [, setCount] = useState(0);
      return (
        <BlockKitProvider
          onOptions={({ value }) => {
            calls.push(value);
            setCount((c) => c + 1);
            return { options: [opt("x", `${value} result`)] as never };
          }}
        >
          <Message blocks={actionsBlock} />
        </BlockKitProvider>
      );
    }
    render(<Host />);

    fireEvent.click(screen.getByRole("combobox", { name: /Pick a fruit/ }));
    await vi.waitFor(() => expect(screen.getByRole("option", { name: "result" })).toBeTruthy());
    await new Promise((r) => setTimeout(r, 300));
    expect(calls).toEqual([""]);
    expect(screen.queryByText("Loading…")).toBeNull();
  });

  it("shows No results when the app returns nothing", async () => {
    render(
      <BlockKitProvider onOptions={() => ({ options: [] })}>
        <Message blocks={actionsBlock} />
      </BlockKitProvider>,
    );
    fireEvent.click(screen.getByRole("combobox", { name: /Pick a fruit/ }));
    await vi.waitFor(() => expect(screen.getByText("😕 Nothing could be found.")).toBeTruthy());
  });
});

// Measured in Block Kit Builder (see the PR): what Slack's option lists show while you type.
describe("<Select> list states", () => {
  const static3 = {
    type: "static_select",
    action_id: "a1",
    placeholder: { type: "plain_text", text: "Pick one" },
    options: [opt("a", "Alpha"), opt("b", "Bravo"), opt("c", "Charlie")],
  } as unknown as SelectElement;

  function renderSelect(element: SelectElement, props = {}) {
    render(
      <BlockKitProvider {...props}>
        <Select element={element} blockId="b1" />
      </BlockKitProvider>,
    );
    return screen.queryByRole("combobox") as HTMLElement;
  }
  const rows = () => screen.queryAllByRole("option").map((o) => o.textContent);

  it("matches what's typed against the start of each word, keeping the options' order", () => {
    const input = renderSelect({
      ...static3,
      options: [
        opt("ny", "New York"),
        opt("oa", "Old Alpha"),
        opt("ab", "Alpha-Beta"),
        opt("xa", "x(alpha)"),
      ],
    } as unknown as SelectElement);
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "al" } });
    expect(rows()).toEqual(["Old AlphaEnter", "Alpha-Beta", "x(alpha)"]);
    fireEvent.change(input, { target: { value: "york" } });
    expect(rows()).toEqual(["New YorkEnter"]);
  });

  it("says nothing could be found when no option matches", () => {
    const input = renderSelect(static3);
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "rav" } });
    expect(rows()).toEqual(["😕 Nothing could be found."]);
    expect(screen.getByRole("option").getAttribute("aria-disabled")).toBe("true");
  });

  // Captured in Block Kit Builder (`@open` references): a list opened with a click highlights its
  // first row in blue, with no Enter key.
  it("highlights the first row in blue, without an Enter key, when a click opens the list", () => {
    const input = renderSelect(static3);
    fireEvent.click(input);
    expect(rows()).toEqual(["Alpha", "Bravo", "Charlie"]);
    const active = screen.getByText("Alpha").closest("[data-active]");
    expect([Boolean(active), active?.hasAttribute("data-typed")]).toEqual([true, false]);
  });

  // Captured in Block Kit Builder (`extra/modal/form@open`): with an option chosen, a click opens
  // the list on its first row; the chosen one is marked with a check in blue, and the field is
  // emptied to the placeholder.
  describe("with an option chosen", () => {
    const chosen = { ...static3, initial_option: opt("b", "Bravo") } as unknown as SelectElement;

    it("opens on the first row, marking the chosen one with a check", () => {
      const input = renderSelect(chosen);
      fireEvent.click(input);
      expect(screen.getByText("Alpha").closest("[data-active]")).toBeTruthy();
      const bravo = screen.getByText("Bravo").closest('[role="option"]')!;
      expect([
        bravo.getAttribute("aria-selected"),
        Boolean(bravo.querySelector(".sbk-select__check")),
      ]).toEqual(["true", true]);
    });

    it("empties the field to the placeholder while the list is open", () => {
      const input = renderSelect(chosen) as HTMLInputElement;
      fireEvent.click(input);
      expect([input.value, input.placeholder]).toEqual(["", "Pick one"]);
    });
  });

  it("moves on from the clicked-open highlight with the first arrow key", () => {
    const input = renderSelect(static3);
    fireEvent.click(input);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getByText("Bravo").closest("[data-active]")).toBeTruthy();
  });

  // contexts/static_select/actions@escape-down and @typed-option.
  it("marks the first row with an Enter key while typing, not when an arrow key opens the list", () => {
    const input = renderSelect(static3);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(rows()).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(screen.getByText("Alpha").closest("[data-active]")).toBeTruthy();
    fireEvent.change(input, { target: { value: "b" } });
    expect(rows()).toEqual(["BravoEnter"]);
  });

  it("drops the Enter key once the arrow keys take over, the first press staying on that row", () => {
    const input = renderSelect(static3);
    fireEvent.change(input, { target: { value: "a" } });
    expect(rows()).toEqual(["AlphaEnter"]);
    fireEvent.change(input, { target: { value: "" } });
    expect(rows()).toEqual(["AlphaEnter", "Bravo", "Charlie"]);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(rows()).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(screen.getByText("Alpha").closest("[data-active]")).toBeTruthy();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getByText("Bravo").closest("[data-active]")).toBeTruthy();
  });

  // contexts/static_select/actions@typed-escape-down.
  it("keeps what was typed after Escape, and offers the same matches when reopened", () => {
    const input = renderSelect(static3) as HTMLInputElement;
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "br" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(input.value).toBe("br");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(rows()).toEqual(["BravoEnter"]);
  });

  // contexts/multi_static_select/modal-input@typed-option and @typed-escape-down: Escape closes the list
  // and leaves the text; ArrowDown opens it on the active row, without the Enter key.
  it("keeps what was typed in a multi-select after Escape, and clears it after a pick", async () => {
    renderSelect({ ...static3, type: "multi_static_select" } as unknown as SelectElement);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "br" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(input.value).toBe("br");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(rows()).toEqual(["Bravo"]);
    await keyDownAsync(input, "Enter");
    expect(screen.getByRole("button", { name: "Remove Bravo" })).toBeTruthy();
    expect(input.value).toBe("");
  });

  // contexts/multi_static_select/modal-input@typed-tab.
  it("picks a multi-select's match on Tab, and keeps the focus in the field", async () => {
    const onAction = vi.fn();
    renderSelect({ ...static3, type: "multi_static_select" } as unknown as SelectElement, {
      onAction,
      surface: "modal",
    });
    const input = screen.getByRole("combobox") as HTMLInputElement;
    input.focus();
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "br" } });
    expect(await keyDownAsync(input, "Tab")).toBe(false);
    expect(screen.getByRole("button", { name: "Remove Bravo" })).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  // contexts/multi_static_select/modal-input@arrow-tab.
  it("picks the row the arrow keys reached in a multi-select on Tab", async () => {
    renderSelect({ ...static3, type: "multi_static_select" } as unknown as SelectElement, {
      surface: "modal",
    });
    const input = screen.getByRole("combobox");
    fireEvent.click(input);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(await keyDownAsync(input, "Tab")).toBe(false);
    expect(screen.getByRole("button", { name: "Remove Bravo" })).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  // contexts/multi_static_select/modal-input@pointed-tab and @typed-pointed-tab.
  it.each(["", "a"])("picks the row the mouse moved to on Tab, with %j typed", async (typed) => {
    renderSelect({ ...static3, type: "multi_static_select" } as unknown as SelectElement);
    const input = screen.getByRole("combobox");
    fireEvent.click(input);
    if (typed) fireEvent.change(input, { target: { value: typed } });
    const last = screen.getAllByRole("option").at(-1)!;
    const name = last.textContent!.replace("Enter", "");
    fireEvent.mouseMove(last);
    expect(await keyDownAsync(input, "Tab")).toBe(false);
    expect(screen.getByRole("button", { name: `Remove ${name}` })).toBeTruthy();
  });

  // Block Kit Builder, 28 December 2026.
  it("grays a multi-select's first row again when the pointer leaves its list", () => {
    renderSelect({ ...static3, type: "multi_static_select" } as unknown as SelectElement);
    const input = screen.getByRole("combobox");
    fireEvent.click(input);
    const [first, , last] = screen.getAllByRole("option");
    fireEvent.mouseMove(last!);
    expect(input.getAttribute("aria-activedescendant")).toBe(last!.id);
    fireEvent.mouseLeave(screen.getByRole("listbox"));
    expect(first!.textContent).toContain("Enter");
    expect(last!.hasAttribute("data-active")).toBe(false);
    expect(input.getAttribute("aria-activedescendant")).toBeNull();
  });

  // Two events of one quick movement, with no render between them.
  it("grays the first row when the pointer crosses a row and leaves before the list is drawn again", async () => {
    renderSelect({ ...static3, type: "multi_static_select" } as unknown as SelectElement);
    await clickAsync(screen.getByRole("combobox"));
    const [first, , last] = screen.getAllByRole("option");
    act(() => {
      fireEvent.mouseMove(last!);
      fireEvent.mouseLeave(screen.getByRole("listbox"));
    });
    expect(first!.textContent).toBe("AlphaEnter");
    expect(last!.textContent).toBe("Charlie");
  });

  // extra/fidelity/multi-static-select/second-picked@down and @escape-down.
  it.each([
    ["a click", async () => {}, "AlphaEnter"],
    [
      "an arrow key",
      async (input: HTMLElement) => {
        await keyDownAsync(input, "Escape");
        await keyDownAsync(input, "ArrowDown");
      },
      "Alpha",
    ],
  ])("opens a multi-select on its first row by %s, with a pick below it", async (by, then, row) => {
    renderSelect({
      ...static3,
      type: "multi_static_select",
      initial_options: [opt("b", "Bravo")],
    } as unknown as SelectElement);
    const input = screen.getByRole("combobox");
    await clickAsync(input);
    await then(input);
    expect(document.querySelector("[data-active]")?.textContent).toBe(row);
    // The first arrow key after a click stays on the gray row.
    await keyDownAsync(input, "ArrowDown");
    expect(document.querySelector("[data-active]")?.textContent).toBe(
      by === "a click" ? "Alpha" : "Bravo",
    );
  });

  // extra/fidelity/multi-static-select/second-picked@leave.
  it("goes to the gray first row on the first arrow key once the pointer has left, with a pick below it", async () => {
    renderSelect({
      ...static3,
      type: "multi_static_select",
      initial_options: [opt("b", "Bravo")],
    } as unknown as SelectElement);
    const input = screen.getByRole("combobox");
    await clickAsync(input);
    fireEvent.mouseMove(screen.getByRole("option", { name: "Charlie" }));
    fireEvent.mouseLeave(screen.getByRole("listbox"));
    await keyDownAsync(input, "ArrowDown");
    expect(input.getAttribute("aria-activedescendant")).toBe(
      screen.getByRole("option", { name: "Alpha" }).id,
    );
    await keyDownAsync(input, "Enter");
    expect(screen.getByRole("button", { name: "Remove Alpha" })).toBeTruthy();
  });

  it("keeps a single select's highlight when the pointer leaves its list", () => {
    renderSelect(static3);
    const input = screen.getByRole("combobox");
    fireEvent.click(input);
    const last = screen.getAllByRole("option").at(-1)!;
    fireEvent.mouseMove(last);
    fireEvent.mouseLeave(screen.getByRole("listbox"));
    expect(input.getAttribute("aria-activedescendant")).toBe(last.id);
  });

  it("leaves a multi-select on Tab once it has its maximum", async () => {
    renderSelect({
      ...static3,
      type: "multi_static_select",
      max_selected_items: 1,
    } as unknown as SelectElement);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "br" } });
    expect(await keyDownAsync(input, "Tab")).toBe(false);
    fireEvent.change(input, { target: { value: "ch" } });
    expect(await keyDownAsync(input, "Tab")).toBe(true);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Remove/ })).toHaveLength(1);
  });

  // contexts/multi_static_select/modal-input@typed-escape-tab.
  it("clears what Escape left in a multi-select once the focus leaves it", async () => {
    renderSelect({ ...static3, type: "multi_static_select" } as unknown as SelectElement);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "br" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(await keyDownAsync(input, "Tab")).toBe(true);
    act(() => input.blur());
    expect(input.value).toBe("");
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });

  it("keeps what Escape left in a multi-select while another window has the focus", () => {
    renderSelect({ ...static3, type: "multi_static_select" } as unknown as SelectElement);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    input.focus();
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "br" } });
    fireEvent.keyDown(input, { key: "Escape" });
    // The window's blur reaches the field too, which stays the document's active element.
    fireEvent.blur(input);
    expect(input.value).toBe("br");
    act(() => input.blur());
    expect(input.value).toBe("");
  });

  it("leaves a multi-select on Tab when nothing matches", async () => {
    renderSelect({ ...static3, type: "multi_static_select" } as unknown as SelectElement);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "zzz" } });
    expect(await keyDownAsync(input, "Tab")).toBe(true);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });

  it("asks for the minimum number of characters before an external select searches", () => {
    renderSelect(
      { type: "external_select", action_id: "e1", min_query_length: 2 } as unknown as SelectElement,
      { onOptions: () => ({ options: [] }) },
    );
    // Captured in Block Kit Builder (`extra/actions/more-elements@open`): Slack's external select
    // is typed into, like the static one, with no search box in its list.
    const input = screen.getByRole("combobox");
    fireEvent.click(input);
    expect(rows()).toEqual(["Type a minimum of 2 characters to see options."]);
    expect(screen.queryByPlaceholderText("Search options")).toBeNull();
    fireEvent.change(input, { target: { value: "x" } });
    expect(rows()).toEqual(["Type a minimum of 2 characters to see options."]);
  });

  it("ticks the options a multi-select already has", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              ...static3,
              type: "multi_static_select",
              initial_options: [opt("a", "Alpha")],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    fireEvent.click(screen.getByRole("combobox"));
    const alpha = screen.getByRole("option", { name: /Alpha/ });
    expect(alpha.querySelector(".sbk-select__check")).toBeTruthy();
    expect(
      screen.getByRole("option", { name: /Bravo/ }).querySelector(".sbk-select__check"),
    ).toBeNull();
  });

  // contexts/multi_static_select/modal-input@clicked-tab.
  it.each([
    ["clicked", (input: HTMLElement) => fireEvent.click(input, { detail: 1 })],
    ["tabbed into", (input: HTMLElement) => fireEvent.focus(input)],
  ])(
    "picks the gray first row of a multi-select %s on Tab, and stays in the field",
    async (_, reach) => {
      render(
        <BlockKitProvider surface="modal">
          <InputBlockContext.Provider value={true}>
            <Select
              element={{ ...static3, type: "multi_static_select" } as unknown as SelectElement}
              blockId="b1"
            />
          </InputBlockContext.Provider>
        </BlockKitProvider>,
      );
      const input = screen.getByRole("combobox");
      reach(input);
      // Not prevented, Tab would move on.
      expect(await keyDownAsync(input, "Tab")).toBe(false);
      expect(screen.getByRole("button", { name: "Remove Alpha" })).toBeTruthy();
      expect(screen.queryByRole("listbox")).toBeNull();
    },
  );

  it("grays the first row of a multi-select focused the moment it appears", () => {
    function Focused() {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => ref.current!.querySelector("input")!.focus(), []);
      return (
        <div ref={ref}>
          <InputBlockContext.Provider value={true}>
            <Select
              element={{ ...static3, type: "multi_static_select" } as unknown as SelectElement}
              blockId="b1"
            />
          </InputBlockContext.Provider>
        </div>
      );
    }
    render(
      <BlockKitProvider surface="modal">
        <Focused />
      </BlockKitProvider>,
    );
    expect(rows()).toEqual(["AlphaEnter", "Bravo", "Charlie"]);
  });

  // contexts/multi_static_select/modal-input@add-remove and @open: a click opens the list on a gray
  // first row with an Enter key. Enter picks it and closes the list; the next arrow key opens it
  // again, and Enter on an option already picked changes nothing.
  it("picks a clicked multi-select's first row with Enter, and never takes a pick away with it", async () => {
    render(
      <BlockKitProvider surface="modal">
        <Select
          element={
            {
              ...static3,
              type: "multi_static_select",
              options: [opt("a", "Alpha"), opt("b", "Bravo")],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const control = screen.getByRole("combobox");
    const picked = () =>
      screen
        .queryAllByRole("option")
        .map((o) => `${o.textContent} ${o.getAttribute("aria-selected")}`);
    fireEvent.click(control, { detail: 1 });
    const alpha = screen.getByRole("option", { name: /Alpha/ });
    expect(alpha.hasAttribute("data-typed")).toBe(true);
    expect(picked()).toEqual(["AlphaEnter false", "Bravo false"]);

    await keyDownAsync(control, "Enter");
    expect(picked()).toEqual([]);
    expect(screen.getByRole("button", { name: /Remove Alpha/ })).toBeTruthy();

    await keyDownAsync(control, "ArrowDown");
    expect(picked()).toEqual(["Alpha true", "Bravo false"]);
    await keyDownAsync(control, "Enter");
    expect(picked()).toEqual(["Alpha true", "Bravo false"]);

    await keyDownAsync(control, "ArrowDown");
    await keyDownAsync(control, "Enter");
    expect(picked()).toEqual([]);
    expect(screen.getAllByRole("button", { name: /^Remove/ })).toHaveLength(2);
  });

  // Block Kit Builder: the typed (grey) row is Slack's `--pseudo-active`, not its active option.
  it("names no active option while the typed highlight is showing", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              ...static3,
              type: "multi_static_select",
              options: [opt("a", "Alpha"), opt("b", "Bravo")],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const control = screen.getByRole("combobox");
    fireEvent.click(control, { detail: 1 });
    expect(control.getAttribute("aria-activedescendant")).toBeNull();
    fireEvent.keyDown(control, { key: "ArrowDown" });
    expect(control.getAttribute("aria-activedescendant")).toBe(
      screen.getByRole("option", { name: /Alpha/ }).id,
    );
  });

  it("separates option groups with a divider", () => {
    const input = renderSelect({
      ...static3,
      options: undefined,
      option_groups: [
        {
          label: { type: "plain_text", text: "Group one" },
          options: [opt("a", "Alpha"), opt("b", "Bravo")],
        },
        { label: { type: "plain_text", text: "Group two" }, options: [opt("c", "Charlie")] },
      ],
    } as unknown as SelectElement);
    fireEvent.click(input);
    expect(document.querySelectorAll(".sbk-select__divider")).toHaveLength(1);
  });
});

describe("<Select> conversation, user and channel sources", () => {
  const cases = [
    ["multi_users_select", "users", "selected_users", ["U1", "U2"]],
    ["multi_conversations_select", "conversations", "selected_conversations", ["C1", "D2"]],
    ["multi_channels_select", "channels", "selected_channels", ["C1", "C2"]],
  ] as const;

  it.each(cases)("%s reports %s ids as %s", async (type, source, field, expected) => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Select element={{ type, action_id: "a1" } as unknown as SelectElement} blockId="b1" />
      </BlockKitProvider>,
    );
    // Typed into the field, as Slack's multi-select is; there's no search box in the list.
    const search = screen.getByRole("combobox");
    fireEvent.click(search);
    expect(screen.queryByPlaceholderText(`Search ${source}`)).toBeNull();
    for (const id of Array.isArray(expected) ? expected : [expected]) {
      fireEvent.change(search, { target: { value: id } });
      await keyDownAsync(search, "Enter");
    }
    expect(onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ type, [field]: expected }),
      expect.anything(),
    );
  });

  it("conversations_select picks a typed conversation ID as selected_conversation", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Select
          element={{ type: "conversations_select", action_id: "a1" } as unknown as SelectElement}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const input = screen.getByRole("combobox");
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "C123" } });
    await keyDownAsync(input, "Enter");
    expect(onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "conversations_select", selected_conversation: "C123" }),
      expect.anything(),
    );
  });

  it("reports multi-select initial ids on mount", () => {
    let state: StateValues = {};
    render(
      <BlockKitProvider onStateChange={(s) => (state = s)}>
        <Select
          element={
            {
              type: "multi_conversations_select",
              action_id: "a1",
              initial_conversations: ["C1", "C2"],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(state.b1?.a1).toEqual({
      type: "multi_conversations_select",
      selected_conversations: ["C1", "C2"],
    });
  });
});

describe("<Select> max_selected_items", () => {
  it("stops adding once the limit is reached, and allows it again after removing one", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Select
          element={
            {
              type: "multi_static_select",
              action_id: "a1",
              max_selected_items: 2,
              options: [opt("a", "A"), opt("b", "B"), opt("c", "C")],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    // Each click pick closes the list, so it's reopened for the next one.
    for (const name of ["A", "B", "C"]) {
      fireEvent.click(screen.getByRole("combobox"));
      await clickAsync(screen.getByRole("option", { name }));
    }
    expect(onAction).toHaveBeenCalledTimes(2);
    expect(onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ selected_options: [sent("a", "A"), sent("b", "B")] }),
      expect.anything(),
    );
  });
});

describe("<Select> multi_external_select with onOptions", () => {
  it("adds options from the app's block_suggestion answers, reported as selected_options", async () => {
    const onOptions = vi.fn(({ value }: { value: string }) => ({
      options: [opt(`${value}-1`, `${value} one`), opt(`${value}-2`, `${value} two`)],
    }));
    const onAction = vi.fn();
    render(
      <BlockKitProvider onOptions={onOptions as never} onAction={onAction}>
        <Message
          blocks={
            [
              {
                type: "actions",
                block_id: "b1",
                elements: [
                  {
                    type: "multi_external_select",
                    action_id: "tags",
                    min_query_length: 1,
                    placeholder: { type: "plain_text", text: "Add tags" },
                  },
                ],
              },
            ] as never
          }
        />
      </BlockKitProvider>,
    );

    // Typed into in the field itself, as Slack's is: the list has no search box.
    const field = screen.getByRole("combobox", { name: "Add tags" });
    expect(screen.getByText("Add tags")).toBeTruthy();
    fireEvent.click(field);
    expect(screen.queryByPlaceholderText("Search options")).toBeNull();
    fireEvent.change(field, { target: { value: "x" } });
    await vi.waitFor(() => expect(screen.getByRole("option", { name: "x one" })).toBeTruthy());
    expect(onOptions).toHaveBeenCalledWith(
      expect.objectContaining({ type: "block_suggestion", action_id: "tags", value: "x" }),
    );
    await clickAsync(screen.getByRole("option", { name: "x one" }));
    expect(document.activeElement).toBe(field);
    expect((field as HTMLInputElement).value).toBe("");
    // With a chip in the field, the placeholder gives way to it.
    expect(screen.queryByText("Add tags")).toBeNull();

    fireEvent.change(field, { target: { value: "y" } });
    await vi.waitFor(() => expect(screen.getByRole("option", { name: "y two" })).toBeTruthy());
    await clickAsync(screen.getByRole("option", { name: "y two" }));
    expect(onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "multi_external_select",
        selected_options: [sent("x-1", "x one"), sent("y-2", "y two")],
      }),
      expect.anything(),
    );
  });
});

describe("<Select> multi_static_select typed into", () => {
  it("filters its options by what's typed into the field, with no search box in the list", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Select
          element={
            {
              type: "multi_static_select",
              action_id: "a1",
              placeholder: { type: "plain_text", text: "Pick some" },
              // Slack's list has no search box however many options it has
              // (`extra/fidelity/multi-static-select/many-items@open`).
              options: "ABCDEFGHIJ".split("").map((l) => opt(l.toLowerCase(), `Option ${l}`)),
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const field = screen.getByRole("combobox", { name: "Pick some" });
    fireEvent.click(field);
    expect(screen.queryByPlaceholderText("Search options")).toBeNull();
    fireEvent.change(field, { target: { value: "option c" } });
    expect(
      screen
        .getAllByRole("option")
        .map((o) => o.querySelector(".sbk-select__option-text")?.textContent),
    ).toEqual(["Option C"]);
    await clickAsync(screen.getByText("Option C"));
    expect(document.activeElement).toBe(field);
    expect((field as HTMLInputElement).value).toBe("");
    expect(onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ selected_options: [sent("c", "Option C")] }),
      expect.anything(),
    );
  });
});

describe("<Select> multi-select chips", () => {
  it("shows an unresolved initial channel as a 'Private channel' chip, not its id", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              type: "multi_channels_select",
              action_id: "a1",
              initial_channels: ["C0UNKNOWN"],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByText("Private channel")).toBeTruthy();
    expect(screen.queryByText("C0UNKNOWN")).toBeNull();
  });

  it("tells the user how many items they can pick when max_selected_items is set", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              type: "multi_external_select",
              action_id: "a1",
              max_selected_items: 3,
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByText("You can select up to 3 items.")).toBeTruthy();
  });

  it("writes the max_selected_items hint as one run of text, as Slack does", () => {
    render(
      <BlockKitProvider>
        <Select
          element={
            {
              type: "multi_external_select",
              action_id: "a1",
              max_selected_items: 1,
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const hint = screen.getByText("You can select up to 1 item.");
    expect([...hint.childNodes].map((n) => n.textContent)).toEqual([
      "You can select up to 1 item.",
    ]);
  });

  function renderChips(onAction = vi.fn()) {
    render(
      <BlockKitProvider onAction={onAction}>
        <Select
          element={
            {
              type: "multi_static_select",
              action_id: "a1",
              options: [opt("a", "Alpha"), opt("b", "Bravo"), opt("c", "Charlie")],
              initial_options: [opt("a", "Alpha"), opt("b", "Bravo")],
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    return onAction;
  }

  it.each(["Enter", " "])("removes a chip with %j on its remove button", async (key) => {
    const onAction = renderChips();
    await keyDownAsync(screen.getByRole("button", { name: "Remove Alpha" }), key);
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "multi_static_select",
        selected_options: [sent("b", "Bravo")],
      }),
      expect.anything(),
    );
    expect(screen.queryByRole("button", { name: "Remove Alpha" })).toBeNull();
  });

  it("removes only the chip when Enter is pressed on it while the menu has a highlighted option", async () => {
    const onAction = renderChips();
    fireEvent.click(screen.getByRole("combobox"));
    // Highlight Charlie, the one option not yet chosen, so Enter would pick it if it got there.
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "End" });
    await keyDownAsync(screen.getByRole("button", { name: "Remove Alpha" }), "Enter");
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ selected_options: [sent("b", "Bravo")] }),
      expect.anything(),
    );
  });
});

// contexts/*_select/modal-input@submit: in an input block Slack's select is named by the block's
// label ("Label"), not its placeholder; the chosen option stays the field's value.
describe("<Select> in an input block", () => {
  const options = [
    { text: { type: "plain_text" as const, text: "Low" }, value: "low" },
    { text: { type: "plain_text" as const, text: "Medium" }, value: "medium" },
  ];
  function renderInput(element: Record<string, unknown>) {
    render(
      <BlockKitProvider surface="modal">
        <Message
          blocks={
            [
              {
                type: "input",
                block_id: "b1",
                label: { type: "plain_text", text: "Priority" },
                element: { action_id: "a1", ...element },
              },
            ] as AnyBlock[]
          }
        />
      </BlockKitProvider>,
    );
  }

  it("names a single select by the block's label, with the chosen option as its value", () => {
    renderInput({
      type: "static_select",
      placeholder: { type: "plain_text", text: "Pick one" },
      options,
      initial_option: options[1],
    });
    const field = screen.getByRole("combobox", { name: "Priority" }) as HTMLInputElement;
    expect(field.value).toBe("Medium");
  });

  it("names a typed-into multi-select by the block's label", () => {
    renderInput({
      type: "multi_static_select",
      placeholder: { type: "plain_text", text: "Pick some" },
      options,
    });
    expect(screen.getByRole("combobox", { name: "Priority" })).toBeTruthy();
  });

  // contexts/multi_users_select/modal-input, extra/fidelity/multi-channels-select/empty: Slack's
  // users, conversations and channels multi-selects are the same typed-into field as its others.
  it.each(["multi_users_select", "multi_conversations_select", "multi_channels_select"])(
    "makes a %s a field typed into, named by the block's label",
    (type) => {
      renderInput({ type, placeholder: { type: "plain_text", text: "Pick some" } });
      const field = screen.getByRole("combobox", { name: "Priority" });
      expect(field.tagName).toBe("INPUT");
      expect(screen.queryByRole("button", { name: /Pick some/ })).toBeNull();
    },
  );

  it("keeps naming a select by its placeholder outside an input block", () => {
    render(
      <BlockKitProvider>
        <Message
          blocks={
            [
              {
                type: "actions",
                elements: [
                  {
                    type: "static_select",
                    action_id: "a1",
                    placeholder: { type: "plain_text", text: "Pick one" },
                    options,
                  },
                ],
              },
            ] as AnyBlock[]
          }
        />
      </BlockKitProvider>,
    );
    expect(screen.getByRole("combobox", { name: "Pick one" })).toBeTruthy();
  });
});

// Block Kit Builder: `extra/payloads/selects@outside-click`.
describe("<Select> pressing another select while one is open", () => {
  const select = (name: string, type = "static_select") => ({
    type,
    action_id: name,
    placeholder: { type: "plain_text", text: name },
    options: [opt("a", "A"), opt("b", "B")],
  });

  /** A mouse's press, release and click, with the focus a press gives unless it's prevented. */
  function press(el: HTMLElement) {
    if (fireEvent.mouseDown(el)) act(() => el.focus());
    fireEvent.mouseUp(el);
    fireEvent.click(el, { detail: 1 });
  }

  function renderSelects(...elements: ReturnType<typeof select>[]) {
    render(
      <BlockKitProvider>
        <Message
          blocks={
            [
              ...elements.map((element) => ({
                type: "input",
                label: { type: "plain_text", text: element.action_id },
                element,
              })),
              {
                type: "actions",
                elements: [
                  {
                    type: "button",
                    action_id: "go",
                    text: { type: "plain_text", text: "Go" },
                  },
                ],
              },
            ] as unknown as AnyBlock[]
          }
        />
      </BlockKitProvider>,
    );
  }
  const field = (name: string) => screen.getByRole("combobox", { name });

  // A press with no release takes the next click, here another test's, until the next press.
  afterEach(() => void fireEvent.mouseDown(document.body));

  it.each([
    ["static_select", "static_select"],
    ["static_select", "multi_static_select"],
    ["multi_static_select", "static_select"],
  ])("only closes the open list, from a %s to a %s", (first, second) => {
    renderSelects(select("First", first), select("Second", second));
    press(field("First"));
    expect(field("First").getAttribute("aria-expanded")).toBe("true");

    press(field("Second"));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(field("First"));

    press(field("Second"));
    expect(field("Second").getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(field("Second"));
  });

  it("still lets a press on something else through", () => {
    renderSelects(select("First"));
    press(field("First"));
    const button = screen.getByRole("button", { name: "Go" });
    const onClick = vi.fn();
    button.addEventListener("click", onClick);
    press(button);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("takes no later click when the press ended without one", async () => {
    renderSelects(select("First"), select("Second"));
    press(field("First"));
    // Released away from where it was pressed, a press makes no click.
    fireEvent.mouseDown(field("Second"));
    fireEvent.mouseUp(document.body);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    fireEvent.click(field("Second"), { detail: 1 });
    expect(field("Second").getAttribute("aria-expanded")).toBe("true");
  });

  /** Counts the clicks that reach the app's button. */
  function countClicks() {
    const button = screen.getByRole("button", { name: "Go" });
    const onClick = vi.fn();
    button.addEventListener("click", onClick);
    return { button, onClick };
  }

  it.each([
    ["a right press", { button: 2 }],
    ["a Ctrl-click", { button: 0, ctrlKey: true }],
    ["a middle press", { button: 1 }],
  ])("leaves %s alone, and closes the list as any press outside does", (_name, init) => {
    renderSelects(select("First"), select("Second"));
    press(field("First"));
    expect(screen.getByRole("listbox")).toBeTruthy();
    const { button, onClick } = countClicks();
    // True unless a handler prevented it.
    expect(fireEvent.mouseDown(field("Second"), init)).toBe(true);
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.click(button, { detail: 1 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  // A release the page never hears of: a dialog of the browser's, or one that a script stops.
  it("takes no click of a later press when the release never came", () => {
    renderSelects(select("First"), select("Second"));
    press(field("First"));
    expect(screen.getByRole("listbox")).toBeTruthy();
    const { button, onClick } = countClicks();
    fireEvent.mouseDown(field("Second"));
    press(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("takes no click of the keyboard or a script when the release never came", () => {
    renderSelects(select("First"), select("Second"));
    press(field("First"));
    expect(screen.getByRole("listbox")).toBeTruthy();
    const { button, onClick } = countClicks();
    fireEvent.mouseDown(field("Second"));
    button.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("<Select> with a confirm dialog", () => {
  const confirm = {
    title: { type: "plain_text", text: "Change the stage?" },
    text: { type: "plain_text", text: "Everyone sees it." },
    confirm: { type: "plain_text", text: "Change it" },
    deny: { type: "plain_text", text: "Keep it" },
  };
  const renderSelect = (type: string, onAction: () => void) =>
    render(
      <BlockKitProvider onAction={onAction}>
        <Select
          element={
            {
              type,
              action_id: "a1",
              options: [opt("a", "Planning"), opt("b", "In review")],
              confirm,
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );

  // extra/actions/select-confirm@pick-asks: Slack's list is gone once the dialog asks. A
  // multi-select's comes back with either answer (extra/actions/clear-confirm@pick-no).
  it.each([
    ["static_select", "leaves it closed", 0],
    ["multi_static_select", "opens it again", 1],
  ])("closes the list of a %s while it asks, and %s when denied", async (type, _, lists) => {
    const onAction = vi.fn();
    renderSelect(type, onAction);
    await clickAsync(screen.getByRole("combobox"));
    await clickAsync(screen.getByRole("option", { name: "In review" }));
    expect(screen.getByText("Change the stage?")).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();

    await clickAsync(screen.getByRole("button", { name: "Keep it" }));
    expect(screen.queryByText("Change the stage?")).toBeNull();
    expect(screen.queryAllByRole("listbox")).toHaveLength(lists);
    expect(onAction).not.toHaveBeenCalled();
  });

  it("still picks the option once confirmed", async () => {
    const onAction = vi.fn();
    renderSelect("static_select", onAction);
    await clickAsync(screen.getByRole("combobox"));
    await clickAsync(screen.getByRole("option", { name: "In review" }));
    await clickAsync(screen.getByRole("button", { name: "Change it" }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});

// extra/actions/clear-confirm@backspace-asks, @backspace-twice and @backspace-yes.
describe("removing a chip of a multi-select in an input block", () => {
  const confirm = {
    title: { type: "plain_text", text: "Change the stage?" },
    confirm: { type: "plain_text", text: "Change it" },
    deny: { type: "plain_text", text: "Keep it" },
  };
  function renderField(more: object = {}) {
    const onAction = vi.fn();
    const element = {
      type: "multi_static_select",
      action_id: "a1",
      options: [opt("a", "Alpha"), opt("b", "Bravo"), opt("c", "Charlie")],
      initial_options: [opt("a", "Alpha"), opt("b", "Bravo")],
      ...more,
    };
    const label = { type: "plain_text", text: "Stages" };
    render(
      <BlockKitProvider onAction={onAction}>
        <Message blocks={[{ type: "input", dispatch_action: true, label, element }] as never} />
      </BlockKitProvider>,
    );
    const chips = () =>
      screen
        .queryAllByRole("button", { name: /^Remove / })
        .map((chip) => chip.getAttribute("aria-label"));
    return { onAction, chips, field: screen.getByRole("combobox") };
  }
  /** Presses the chip's "x" as a real click does, which focuses it first. */
  const removeBravo = async () => {
    const remove = screen.getByRole("button", { name: "Remove Bravo" });
    await act(async () => remove.focus());
    await clickAsync(remove);
  };

  it("asks first, and keeps the chip when the reader says no", async () => {
    const { onAction, chips, field } = renderField({ confirm });
    await removeBravo();
    expect(screen.getByText("Change the stage?")).toBeTruthy();
    expect(chips()).toEqual(["Remove Alpha", "Remove Bravo"]);

    await clickAsync(screen.getByRole("button", { name: "Keep it" }));
    expect(chips()).toEqual(["Remove Alpha", "Remove Bravo"]);
    expect(onAction).not.toHaveBeenCalled();
    // Slack puts the focus on the field, which opens its list.
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  it("removes it and sends one action once the reader says yes", async () => {
    const { onAction, chips } = renderField({ confirm });
    await removeBravo();
    await clickAsync(screen.getByRole("button", { name: "Change it" }));
    expect(chips()).toEqual(["Remove Alpha"]);
    expect(onAction).toHaveBeenCalledTimes(1);
    // A multi-select doesn't send its `confirm` back, as other elements do.
    expect(onAction.mock.calls[0]?.[0]).not.toHaveProperty("confirm");
  });

  // clear-confirm@press-chosen and contexts/multi_static_select/modal-input@press-chosen.
  it.each([
    ["with", { confirm }],
    ["without", {}],
  ])("does nothing on a press on a chosen option, %s a confirm", async (_, more) => {
    const { onAction, chips, field } = renderField(more);
    await clickAsync(field);
    field.focus();
    await clickAsync(screen.getByRole("option", { name: "Alpha" }));
    expect(screen.queryByText("Change the stage?")).toBeNull();
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(document.activeElement).toBe(field);
    expect(chips()).toEqual(["Remove Alpha", "Remove Bravo"]);
    expect(onAction).not.toHaveBeenCalled();
  });

  // contexts/multi_static_select/modal-input@arrow-up.
  it("opens its closed list with ArrowDown, not with ArrowUp", async () => {
    const { field } = renderField();
    await clickAsync(field);
    await keyDownAsync(field, "Escape");
    await keyDownAsync(field, "ArrowUp");
    expect(screen.queryByRole("listbox")).toBeNull();
    await keyDownAsync(field, "ArrowDown");
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  // clear-confirm@pick-yes and @pick-no.
  it.each([
    ["Change it", ["Remove Alpha", "Remove Bravo", "Remove Charlie"]],
    ["Keep it", ["Remove Alpha", "Remove Bravo"]],
  ])("goes back to the open list after a pick that is answered %s", async (answer, left) => {
    const { chips, field } = renderField({ confirm });
    await act(async () => field.focus());
    await clickAsync(field);
    await clickAsync(screen.getByRole("option", { name: "Charlie" }));
    await clickAsync(screen.getByRole("button", { name: answer }));
    expect(chips()).toEqual(left);
    // Its first row is grayed, with the Enter key.
    expect(within(screen.getByRole("listbox")).getByText("Enter")).toBeTruthy();
    expect(document.activeElement).toBe(field);
  });

  // contexts/multi_static_select/modal-input@escape-down and @pick-type.
  it.each([
    ["without a pick", {}],
    ["with a pick", { initial_options: [opt("a", "Alpha")] }],
  ])(
    "opens its closed list %s on the active row with an arrow key, on a gray one by typing",
    async (_, more) => {
      const { field } = renderField({ initial_options: undefined, ...more });
      const alpha = () => screen.getByRole("option", { name: /Alpha/ });
      await clickAsync(field);
      await keyDownAsync(field, "Escape");
      await keyDownAsync(field, "ArrowDown");
      expect(alpha().hasAttribute("data-typed")).toBe(false);
      expect(field.getAttribute("aria-activedescendant")).toBe(alpha().id);

      await keyDownAsync(field, "Escape");
      fireEvent.change(field, { target: { value: "a" } });
      expect(alpha().hasAttribute("data-typed")).toBe(true);
      expect(field.hasAttribute("aria-activedescendant")).toBe(false);
    },
  );

  it("doesn't ask for an option more than max_selected_items allows", async () => {
    const { onAction, field } = renderField({ confirm, max_selected_items: 2 });
    await clickAsync(field);
    await clickAsync(screen.getByRole("option", { name: "Charlie" }));
    expect(screen.queryByText("Change the stage?")).toBeNull();
    expect(onAction).not.toHaveBeenCalled();
  });

  const modal = { type: "modal", title: { type: "plain_text", text: "Why?" }, blocks: [] };

  it.each([
    ["at once", (open: () => void) => open()],
    ["a moment later", (open: () => void) => void setTimeout(open, 5)],
  ])("closes the list under a modal the app opens %s, which has the focus", async (_, when) => {
    const { onAction } = renderField({ confirm });
    onAction.mockImplementation((_action, { views }) => when(() => views.open(modal)));
    await removeBravo();
    await clickAsync(screen.getByRole("button", { name: "Change it" }));
    const dialog = await screen.findByRole("dialog", { name: "Why?" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("leaves the list closed when an update disables the select while it asks", async () => {
    const element = {
      type: "multi_static_select",
      action_id: "a1",
      options: [opt("a", "Alpha"), opt("b", "Bravo")],
      initial_options: [opt("b", "Bravo")],
      confirm,
    };
    const label = { type: "plain_text", text: "Stages" };
    const tree = (disabled: boolean) => (
      <BlockKitProvider>
        <Message
          blocks={
            [{ type: "input", block_id: "b", label, element: { ...element, disabled } }] as never
          }
        />
      </BlockKitProvider>
    );
    const { rerender } = render(tree(false));
    await removeBravo();
    await act(async () => rerender(tree(true)));
    expect(screen.queryByText("Change the stage?")).toBeNull();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByText("Bravo")).toBeTruthy();
  });

  it("asks for the last chip on the second Backspace in the empty field", async () => {
    const { onAction, chips, field } = renderField({ confirm });
    await clickAsync(field);
    await keyDownAsync(field, "Backspace");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByText("Change the stage?")).toBeNull();

    await keyDownAsync(field, "Backspace");
    expect(screen.getByText("Change the stage?")).toBeTruthy();
    await clickAsync(screen.getByRole("button", { name: "Change it" }));
    expect(chips()).toEqual(["Remove Alpha"]);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  const marked = () =>
    [...document.querySelectorAll(".sbk-select__chip--marked")].map((el) => el.textContent);

  // extra/actions/clear-confirm@backspace-marks and @mark-stays.
  it("marks the last chip on the first Backspace, and takes it on the next, also after ArrowDown and Escape", async () => {
    const { onAction, chips, field } = renderField();
    await clickAsync(field);
    expect(marked()).toEqual([]);
    await keyDownAsync(field, "Backspace");
    expect(marked()).toEqual(["Bravo"]);
    await keyDownAsync(field, "ArrowDown");
    await keyDownAsync(field, "Escape");
    expect(marked()).toEqual(["Bravo"]);
    expect(chips()).toEqual(["Remove Alpha", "Remove Bravo"]);
    await keyDownAsync(field, "Backspace");
    expect(chips()).toEqual(["Remove Alpha"]);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  // contexts/multi_static_select/modal-input@backspaces and @mark-pick.
  it("marks the chip before the one Backspace took, so the next Backspace takes that", async () => {
    const { chips, field } = renderField({
      initial_options: [opt("a", "Alpha"), opt("b", "Bravo"), opt("c", "Charlie")],
    });
    await clickAsync(field);
    await act(async () => field.focus());
    await keyDownAsync(field, "Backspace");
    await keyDownAsync(field, "Backspace");
    expect(marked()).toEqual(["Bravo"]);
    await keyDownAsync(field, "ArrowLeft");
    await keyDownAsync(field, "Backspace");
    expect(chips()).toEqual(["Remove Bravo"]);
    // Nothing is before the first chip.
    expect(marked()).toEqual([]);
  });

  // extra/actions/clear-confirm@mark-stays and @mark-moves.
  it("moves the mark to the chip before with ArrowLeft, and takes it away with ArrowRight", async () => {
    const { field } = renderField();
    await clickAsync(field);
    await keyDownAsync(field, "ArrowLeft");
    expect(marked()).toEqual(["Bravo"]);
    expect(screen.queryByRole("listbox")).toBeNull();
    await keyDownAsync(field, "ArrowLeft");
    expect(marked()).toEqual(["Alpha"]);
    await keyDownAsync(field, "ArrowLeft");
    expect(marked()).toEqual([]);
    await keyDownAsync(field, "ArrowLeft");
    await keyDownAsync(field, "ArrowRight");
    expect(marked()).toEqual([]);
  });

  // extra/actions/clear-confirm@mark-delete.
  it("takes the marked chip with Delete, and none when none is marked", async () => {
    const { chips, field } = renderField();
    await clickAsync(field);
    await keyDownAsync(field, "Delete");
    expect(chips()).toEqual(["Remove Alpha", "Remove Bravo"]);
    await keyDownAsync(field, "ArrowLeft");
    await keyDownAsync(field, "ArrowLeft");
    await keyDownAsync(field, "Delete");
    expect(chips()).toEqual(["Remove Bravo"]);
  });

  // extra/actions/clear-confirm@mark-typed.
  it("asks for the marked chip when something is typed, which stays", async () => {
    const { chips, field } = renderField({ confirm });
    await clickAsync(field);
    await keyDownAsync(field, "Backspace");
    await act(async () => void fireEvent.change(field, { target: { value: "ch" } }));
    expect(screen.getByText("Change the stage?")).toBeTruthy();
    expect(marked()).toEqual([]);
    await clickAsync(screen.getByRole("button", { name: "Change it" }));
    expect(chips()).toEqual(["Remove Alpha"]);
    expect((field as HTMLInputElement).value).toBe("ch");
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });

  describe("the list under the dialog, after typing over the marked chip", () => {
    const element = {
      type: "multi_static_select",
      action_id: "a1",
      options: [opt("a", "Alpha"), opt("b", "Bravo")],
      initial_options: [opt("b", "Bravo")],
      confirm,
    };
    const label = { type: "plain_text", text: "Stages" };
    const block = { type: "input", block_id: "b", label, element };
    const typeOverMark = async () => {
      const field = screen.getByRole("combobox") as HTMLInputElement;
      await clickAsync(field);
      await keyDownAsync(field, "Backspace");
      await act(async () => void fireEvent.change(field, { target: { value: "a" } }));
      expect(screen.getByText("Change the stage?")).toBeTruthy();
      expect(screen.getByRole("listbox")).toBeTruthy();
      return field;
    };

    it("closes when an update hides the block behind Show more", async () => {
      const above = Array.from({ length: 5 }, (_, i) => ({ type: "divider", block_id: `d${i}` }));
      const tree = (blocks: object[]) => (
        <BlockKitProvider>
          <Message message={{ attachments: [{ blocks }] } as never} />
        </BlockKitProvider>
      );
      const { rerender } = render(tree([block]));
      await typeOverMark();
      await act(async () => rerender(tree([...above, block])));
      expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("stays, with what is typed, on a press on the dialog and on Escape in a modal", async () => {
      const view = { type: "modal", title: { type: "plain_text", text: "Plan" }, blocks: [block] };
      render(
        <BlockKitProvider>
          <Modal view={view as never} />
        </BlockKitProvider>,
      );
      const field = await typeOverMark();
      await act(async () => void fireEvent.mouseDown(screen.getByText("Change the stage?")));
      expect(screen.getByRole("listbox")).toBeTruthy();
      await keyDownAsync(document.activeElement as HTMLElement, "Escape");
      expect(screen.queryByText("Change the stage?")).toBeNull();
      expect(field.value).toBe("a");
      expect(screen.getByRole("listbox")).toBeTruthy();
    });
  });

  it("leaves the marked chip alone while text is composed, and takes it at the end", async () => {
    const { chips, field } = renderField({ confirm });
    await clickAsync(field);
    await keyDownAsync(field, "Backspace");
    const compose = (value: string) =>
      act(async () => void fireEvent.input(field, { target: { value }, isComposing: true }));
    fireEvent.compositionStart(field);
    await compose("k");
    expect(screen.queryByText("Change the stage?")).toBeNull();
    // Given up: nothing is typed.
    await compose("");
    await act(async () => void fireEvent.compositionEnd(field));
    expect(screen.queryByText("Change the stage?")).toBeNull();
    expect(marked()).toEqual(["Bravo"]);

    fireEvent.compositionStart(field);
    await compose("か");
    await act(async () => void fireEvent.compositionEnd(field));
    expect(screen.getByText("Change the stage?")).toBeTruthy();
    await clickAsync(screen.getByRole("button", { name: "Change it" }));
    expect(chips()).toEqual(["Remove Alpha"]);
  });

  // As before the marks were shared with the selection dialog, whose list does close
  // (contexts/multi_static_select/accessory@dialog-mark-open).
  it("leaves a list ArrowDown opened open while Backspace takes the marked chip", async () => {
    const { chips, field } = renderField();
    await clickAsync(field);
    await keyDownAsync(field, "Backspace");
    await keyDownAsync(field, "ArrowDown");
    await keyDownAsync(field, "Backspace");
    expect(chips()).toEqual(["Remove Alpha"]);
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  /** A click on a chip's name, as the browser sends it: the press comes first. */
  const clickChip = async (name: string) => {
    const chip = screen.getByText(name, { selector: ".sbk-select__chip *" });
    await act(async () => void fireEvent.mouseDown(chip));
    await act(async () => void fireEvent.mouseUp(chip));
    await clickAsync(chip);
  };

  // extra/{input,modal}/multi-select-backspace@chip-click, @chip-click-again and @chip-click-other.
  it("marks a clicked chip and leaves the list closed, so Backspace takes that chip", async () => {
    const { onAction, chips, field } = renderField();
    await clickChip("Bravo");
    expect(marked()).toEqual(["Bravo"]);
    await clickChip("Alpha");
    await clickChip("Alpha");
    expect(marked()).toEqual(["Alpha"]);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(field);
    expect(onAction).not.toHaveBeenCalled();
    await keyDownAsync(field, "Backspace");
    expect(chips()).toEqual(["Remove Bravo"]);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  // extra/input/multi-select-backspace@chip-click-type.
  it("types over a clicked chip", async () => {
    const { chips, field } = renderField();
    await clickChip("Alpha");
    await act(async () => void fireEvent.change(field, { target: { value: "c" } }));
    expect(chips()).toEqual(["Remove Bravo"]);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["CharlieEnter"]);
  });

  // extra/{input,modal}/multi-select-backspace@chip-click-open.
  it("only closes an open list on a click on a chip", async () => {
    const { chips, field } = renderField();
    await clickAsync(field);
    act(() => field.focus());
    await clickChip("Alpha");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(marked()).toEqual([]);
    await keyDownAsync(field, "Backspace");
    expect(marked()).toEqual(["Bravo"]);
    expect(chips()).toEqual(["Remove Alpha", "Remove Bravo"]);
  });

  // extra/input/multi-select-backspace@chip-click-typed-open.
  it("closes the open list and clears what's typed on a click on a chip, and marks none", async () => {
    const { chips, field } = renderField();
    await clickAsync(field);
    await act(async () => void fireEvent.change(field, { target: { value: "ch" } }));
    await clickChip("Alpha");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field).toHaveProperty("value", "");
    expect(marked()).toEqual([]);
    expect(chips()).toEqual(["Remove Alpha", "Remove Bravo"]);
  });

  describe("with typed text left by Escape", () => {
    async function leaveTyped() {
      const all = renderField();
      await clickAsync(all.field);
      await act(async () => void fireEvent.change(all.field, { target: { value: "ch" } }));
      await keyDownAsync(all.field, "Escape");
      return all;
    }

    // extra/input/multi-select-backspace@chip-click-typed-closed.
    it("marks a clicked chip, and Backspace takes that chip and leaves the text", async () => {
      const { chips, field } = await leaveTyped();
      await clickChip("Alpha");
      expect(marked()).toEqual(["Alpha"]);
      expect(screen.queryByRole("listbox")).toBeNull();
      // The browser deletes a character unless the key is prevented.
      expect(await keyDownAsync(field, "Backspace")).toBe(false);
      expect(chips()).toEqual(["Remove Bravo"]);
      expect(field).toHaveProperty("value", "ch");
      expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["CharlieEnter"]);
    });

    // extra/input/multi-select-backspace@chip-click-typed-backspaces.
    it("marks the chip before the one Backspace took, which the next Backspace takes", async () => {
      const { chips, field } = await leaveTyped();
      await clickChip("Bravo");
      await keyDownAsync(field, "Backspace");
      expect(marked()).toEqual(["Alpha"]);
      expect(await keyDownAsync(field, "Backspace")).toBe(false);
      expect(chips()).toEqual([]);
      expect(field).toHaveProperty("value", "ch");
    });

    // extra/input/multi-select-backspace@chip-click-typed-on.
    it("takes the chip before it too when typing goes on", async () => {
      const { chips, field } = await leaveTyped();
      await clickChip("Bravo");
      await keyDownAsync(field, "Backspace");
      await act(async () => void fireEvent.change(field, { target: { value: "cha" } }));
      expect(chips()).toEqual([]);
      expect(field).toHaveProperty("value", "cha");
    });

    // Ours: the reader who holds the key too long would lose the text as well.
    it.each(["Backspace", "Delete"])(
      "keeps the text while %s is still held after it took a chip",
      async (key) => {
        const { chips, field } = await leaveTyped();
        await clickChip("Alpha");
        await keyDownAsync(field, key);
        const held = () => act(async () => fireEvent.keyDown(field, { key, repeat: true }));
        expect(await held()).toBe(false);
        expect(await held()).toBe(false);
        expect(chips()).toEqual(["Remove Bravo"]);
        // Pressed again, it is the text's own.
        expect(await keyDownAsync(field, key)).toBe(true);
        expect(await held()).toBe(true);
      },
    );

    it.each(["ArrowLeft", "ArrowRight"])(
      "leaves %s to the text, and drops the mark",
      async (key) => {
        const { field } = await leaveTyped();
        await clickChip("Bravo");
        expect(await keyDownAsync(field, key)).toBe(true);
        expect(marked()).toEqual([]);
      },
    );
  });

  // contexts/multi_static_select/modal-input@mark-pick.
  it("keeps the mark through a pick, so the next Backspace takes that chip", async () => {
    const { chips, field } = renderField();
    await clickAsync(field);
    await act(async () => field.focus());
    await keyDownAsync(field, "Backspace");
    await keyDownAsync(field, "ArrowDown");
    await clickAsync(screen.getByRole("option", { name: "Charlie" }));
    expect(marked()).toEqual(["Bravo"]);
    await keyDownAsync(field, "Backspace");
    expect(chips()).toEqual(["Remove Alpha", "Remove Charlie"]);
  });

  // Seen in Block Kit Builder on 25 December 2026.
  it("takes the mark away when a pick asks first, so the next Backspace marks the new chip", async () => {
    const { chips, field } = renderField({ confirm });
    await clickAsync(field);
    await act(async () => field.focus());
    await keyDownAsync(field, "Backspace");
    await keyDownAsync(field, "ArrowDown");
    await clickAsync(screen.getByRole("option", { name: "Charlie" }));
    await clickAsync(screen.getByRole("button", { name: "Change it" }));
    expect(marked()).toEqual([]);
    await keyDownAsync(field, "Backspace");
    expect(marked()).toEqual(["Charlie"]);
    expect(chips()).toHaveLength(3);
  });

  // Slack says nothing here: its mark is only a color.
  describe("the status for a screen reader", () => {
    const status = () => screen.getByRole("status").textContent;

    it("says which chip is marked and that it was removed", async () => {
      const { field } = renderField();
      await clickAsync(field);
      expect(status()).toBe("");
      await keyDownAsync(field, "Backspace");
      expect(status()).toBe("Bravo marked, press Backspace to remove");
      await keyDownAsync(field, "ArrowLeft");
      expect(status()).toBe("Alpha marked, press Backspace to remove");
      await keyDownAsync(field, "Backspace");
      expect(status()).toBe("Alpha removed");
      // Marking and unmarking the next one doesn't say it again.
      await keyDownAsync(field, "Backspace");
      await keyDownAsync(field, "ArrowRight");
      expect(status()).toBe("");
    });

    it("says which chip went and which is marked next", async () => {
      const { field } = renderField();
      await clickAsync(field);
      await act(async () => field.focus());
      await keyDownAsync(field, "Backspace");
      await keyDownAsync(field, "Backspace");
      expect(status()).toBe("Bravo removed. Alpha marked, press Backspace to remove");
      await keyDownAsync(field, "ArrowRight");
      expect(status()).toBe("");
    });

    it("says it for a chip removed with its x, each time", async () => {
      const { field } = renderField();
      await removeBravo();
      expect(status()).toBe("Bravo removed");
      await clickAsync(field);
      await clickAsync(screen.getByRole("option", { name: "Bravo" }));
      // Emptied, so the same words are news the next time.
      expect(status()).toBe("");
      await removeBravo();
      expect(status()).toBe("Bravo removed");
    });

    it("says it for each of two chips with the same name", async () => {
      const twice = [opt("a", "Alpha"), opt("b", "Alpha")];
      renderField({ options: twice, initial_options: twice });
      const removeFirst = () =>
        clickAsync(screen.getAllByRole("button", { name: "Remove Alpha" })[0]!);
      await removeFirst();
      const said = screen.getByRole("status").firstChild;
      await removeFirst();
      expect(status()).toBe("Alpha removed");
      // The same words are only news when they're a new node.
      expect(screen.getByRole("status").firstChild).not.toBe(said);
    });

    it("says nothing was removed when the reader answers no", async () => {
      const { field } = renderField({ confirm });
      await clickAsync(field);
      await act(async () => field.focus());
      await keyDownAsync(field, "Backspace");
      await keyDownAsync(field, "Backspace");
      await clickAsync(screen.getByRole("button", { name: "Keep it" }));
      expect(status()).toBe("");
      await removeBravo();
      await clickAsync(screen.getByRole("button", { name: "Change it" }));
      expect(status()).toBe("Bravo removed");
    });
  });

  it("unmarks the chip when the focus leaves the field", async () => {
    const { chips, field } = renderField();
    await act(async () => field.focus());
    await keyDownAsync(field, "Backspace");
    await act(async () => field.blur());
    expect(marked()).toEqual([]);
    await keyDownAsync(field, "Backspace");
    expect(chips()).toEqual(["Remove Alpha", "Remove Bravo"]);
  });

  it("keeps the chips while Backspace deletes what's typed", async () => {
    const { chips, field } = renderField();
    await clickAsync(field);
    fireEvent.change(field, { target: { value: "ch" } });
    await keyDownAsync(field, "Backspace");
    fireEvent.change(field, { target: { value: "c" } });
    await keyDownAsync(field, "Backspace");
    fireEvent.change(field, { target: { value: "" } });
    await keyDownAsync(field, "Backspace");
    expect(chips()).toEqual(["Remove Alpha", "Remove Bravo"]);
  });
});

// extra/fidelity/static-select/no-search and no-search-modal.
describe("<Select> static_select with show_search_input: false", () => {
  const options = [
    { ...opt("a", "Planning"), description: { type: "plain_text", text: "Scope is open" } },
    opt("b", "In review"),
  ];
  const renderSelect = (more: object = {}, onAction = vi.fn()) => {
    render(
      <BlockKitProvider onAction={onAction}>
        <Select
          element={
            {
              type: "static_select",
              action_id: "a1",
              placeholder: { type: "plain_text", text: "Pick a stage" },
              options,
              show_search_input: false,
              ...more,
            } as unknown as SelectElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    return onAction;
  };

  it("is a button with its placeholder between dashes, not a field to type in", () => {
    renderSelect();
    const field = screen.getByRole("combobox", { name: "Pick a stage" });
    expect(field.tagName).toBe("BUTTON");
    expect(field.textContent).toBe("--Pick a stage--");
    expect(document.querySelector("input")).toBeNull();
  });

  // extra/fidelity/static-select/no-search-long
  it("shows an emoji code in its placeholder as the character, and is named by the code", () => {
    const shown = (placeholder: object) => {
      renderSelect({ placeholder: { type: "plain_text", ...placeholder } });
      const field = screen.getByRole("combobox");
      const seen = [field.textContent, field.getAttribute("aria-label")];
      cleanup();
      return seen;
    };
    expect(shown({ text: ":rocket: go" })).toEqual(["--🚀 go--", ":rocket: go"]);
    expect(shown({ text: ":wave::skin-tone-4: hi" })[0]).toBe("--👋🏽 hi--");
    expect(shown({ text: ":no-such-emoji: go" })[0]).toBe("--:no-such-emoji: go--");
    expect(shown({ text: ":rocket: go", emoji: false })[0]).toBe("--:rocket: go--");
  });

  it("stays a typed-into field when the field is true or left out", () => {
    renderSelect({ show_search_input: true });
    expect(screen.getByRole("combobox").tagName).toBe("INPUT");
    cleanup();
    renderSelect({ show_search_input: undefined });
    expect(screen.getByRole("combobox").tagName).toBe("INPUT");
  });

  it("opens on its first row, names it the active option, and offers no search however long", async () => {
    const many = Array.from({ length: 12 }, (_, i) => opt(`o${i}`, `Option ${i + 1}`));
    renderSelect({ options: many });
    const field = screen.getByRole("combobox");
    await clickAsync(field);
    const first = screen.getByRole("option", { name: "Option 1" });
    expect(field.getAttribute("aria-activedescendant")).toBe(first.id);
    expect(document.querySelector("input")).toBeNull();
  });

  it("opens on the chosen option, and shows it with its description when closed", async () => {
    renderSelect({ initial_option: options[1] });
    const field = screen.getByRole("combobox");
    expect(field.textContent).toBe("In review");
    await clickAsync(field);
    expect(field.getAttribute("aria-activedescendant")).toBe(
      screen.getByRole("option", { name: "In review" }).id,
    );
    await clickAsync(screen.getByRole("option", { name: /Planning/ }));
    expect(field.textContent).toBe("PlanningScope is open");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  describe("with the keyboard", () => {
    const stages = [opt("p", "Planning"), opt("i", "In review"), opt("r", "Released")];
    /** The highlighted option's text, by what the field names as active, or undefined. */
    const active = () => {
      const id = screen.getByRole("combobox").getAttribute("aria-activedescendant");
      return id ? document.getElementById(id)?.textContent : undefined;
    };
    const press = (key: string) => keyDownAsync(screen.getByRole("combobox"), key);

    // no-search@ends
    it("stops at the first and the last option", async () => {
      renderSelect({ options: stages });
      await press("ArrowDown");
      expect(active()).toBe("Planning");
      await press("ArrowUp");
      expect(active()).toBe("Planning");
      await press("End");
      await press("ArrowDown");
      expect(active()).toBe("Released");
      await press("Escape");
      expect(screen.queryByRole("listbox")).toBeNull();
    });

    // no-search@arrows-enter, @keys-open, @arrows-tab
    it.each(["Enter", " ", "Tab"])("picks the highlighted option with %j", async (key) => {
      const onAction = renderSelect({ options: stages });
      await press(" ");
      expect(active()).toBe("Planning");
      await press("ArrowDown");
      await press(key);
      expect(onAction).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("combobox").textContent).toBe("In review");
      expect(screen.queryByRole("listbox")).toBeNull();
    });

    // no-search@closed-letter, @letter
    it("goes to the option that starts with a letter, opening the list if it's closed", async () => {
      renderSelect({ options: stages });
      await press("r");
      expect(active()).toBe("Released");
      await press("Escape");
      await press("ArrowDown");
      expect(active()).toBe("Planning");
    });

    // no-search@letters
    it("looks letters typed right after each other up together", async () => {
      renderSelect({ options: [...stages, opt("v", "Reverted")] });
      await press("ArrowDown");
      await press("i");
      expect(active()).toBe("In review");
      await press("r");
      expect(active()).toBe("Planning");
      await press("Escape");
      await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
      for (const letter of "rev") await press(letter);
      expect(active()).toBe("Reverted");
    });

    it("leaves a letter pressed with Ctrl or Cmd to the browser", () => {
      renderSelect({ options: stages });
      const field = screen.getByRole("combobox");
      expect(fireEvent.keyDown(field, { key: "r", metaKey: true })).toBe(true);
      expect(fireEvent.keyDown(field, { key: "r", ctrlKey: true })).toBe(true);
      expect(screen.queryByRole("listbox")).toBeNull();
    });
  });

  // The browser's own Tab would run after the dialog took the focus, and reach its close button.
  it("lets Tab move the focus on after a pick, unless a confirm dialog opens for it", async () => {
    renderSelect();
    await clickAsync(screen.getByRole("combobox"));
    expect(await keyDownAsync(screen.getByRole("combobox"), "Tab")).toBe(true);
    cleanup();

    const confirm = { title: { type: "plain_text", text: "Move the release?" } };
    const onAction = renderSelect({ confirm });
    await clickAsync(screen.getByRole("combobox"));
    expect(await keyDownAsync(screen.getByRole("combobox"), "Tab")).toBe(false);
    expect(screen.getByRole("alertdialog", { name: "Move the release?" })).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onAction).not.toHaveBeenCalled();
  });

  it("sends the same action as the field that searches", async () => {
    const onAction = renderSelect();
    await clickAsync(screen.getByRole("combobox"));
    await clickAsync(screen.getByRole("option", { name: "In review" }));
    expect(onAction.mock.calls[0]?.[0]).toMatchObject({
      type: "static_select",
      selected_option: sent("b", "In review"),
    });
  });
});

describe("<Select> option rows", () => {
  // `contexts/multi_static_select/accessory@open-focus-option-1` (recaptured December 2026): Slack's
  // rows sit on 22.5px lines, which puts their text 0.75px higher than 22.0002px ones.
  it("sets each option on Slack's 22.5px lines (15px / 1.5)", () => {
    expect(cssRule("elements/Select.css", ".sbk-select__option")).toContain("font: 15px / 1.5 ");
  });
});

describe("<Select> long placeholder in an input block", () => {
  // `extra/fidelity/multi-static-select/long-content`: Slack's placeholder wraps across the empty
  // field and the field's own edge clips it, so the top of its second line reaches into the bottom
  // padding. Cutting the placeholder to one line box hides that line entirely.
  const EMPTY = ".sbk-input__element .sbk-select--multi:not(.sbk-select--chips)";

  it("lets the placeholder wrap past its first line, for the field to clip", () => {
    const rule = cssRule("elements/Select.css", `${EMPTY} .sbk-select__placeholder`);
    expect(rule).toContain("height: auto");
    expect(rule).toContain("overflow: visible");
  });

  it("clips the empty field at its padding edge, keeping the input on one line", () => {
    expect(cssRule("elements/Select.css", `${EMPTY} .sbk-select__control`)).toContain(
      "overflow: hidden",
    );
    expect(cssRule("elements/Select.css", `${EMPTY} .sbk-select__typed`)).toContain(
      "grid-template-rows: 1lh",
    );
  });
});
