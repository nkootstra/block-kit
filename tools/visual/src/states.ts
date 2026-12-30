/**
 * How compare.ts reaches a captured state on our rendering (see names.ts for reference names).
 * `ours` clicks through our rendering the way the reference was clicked through in Block Kit
 * Builder; `reference` restores what a DOM snapshot can't record, such as a scroll offset.
 */
import type { ElementHandle, Locator, Page } from "playwright";
import { type InputState, parseInputState, parseReferenceName } from "./names";
import { type Probe, probeSnapshots, runSteps, type Step, type TargetSpec } from "./probes";
import { scrollOursToEnd } from "./scrollers";
import { findTarget, OURS, ourRoot, type Target } from "./targets";

export interface State {
  /** `reference` is the reference's page, open on its own when the state has a popover. */
  ours: (page: Page, reference?: Page) => Promise<void>;
  reference?: (page: Page) => Promise<void>;
  /** The state is the pointer resting on a control: don't move it away before the screenshot. */
  keepPointer?: boolean;
  /** The state holds the mouse button down; release it (probes.ts `releasePress`) once drawn. */
  pressed?: boolean;
  /**
   * The state shows picked members but not the list they came from, so ours lists the members on the
   * reference's chips.
   */
  listsPicked?: boolean;
  /** The address of the control recorded steps left the pointer on, as the meta's `targets` has it. */
  hovered?: string;
}

/** States captured for one fixture, keyed `<fixture>@<interaction>`. */
export const STATES: Record<string, State> = {
  "catalog/agents/plan@expanded": { ours: (p) => p.click(".sbk-plan__pill") },
  "catalog/agents/plan-error@expanded": { ours: (p) => p.click(".sbk-plan__pill") },
  "catalog/agents/plan@tasks-collapsed": {
    ours: async (p) => {
      await p.click(".sbk-plan__pill");
      for (const header of await p.locator("button.sbk-plan__task-header").all()) {
        await header.click();
      }
    },
  },
  "catalog/agents/task-card@expanded": { ours: (p) => p.click(".sbk-task-card__pill") },
  "catalog/container/collapsible@collapsed": {
    ours: (p) => p.click(".sbk-container__header--button"),
  },
  "catalog/data-visualization/area-multi-series@menu": {
    ours: (p) => runSteps(p, [{ click: "menu-1" }]),
  },
  "catalog/image/title@hidden": { ours: (p) => p.click(".sbk-image__toggle") },
  "catalog/image/no-title@hidden": { ours: (p) => p.click(".sbk-image__toggle") },
  "catalog/table/simple-table@actions": {
    ours: (p) => p.getByRole("cell", { name: "Datum 1", exact: true }).hover(),
    keepPointer: true,
  },
  "catalog/table/numeric-sort-data-table@sort-asc": {
    ours: async (p) => {
      await p.getByRole("button", { name: "Amount" }).click();
      await p.getByRole("menuitemradio", { name: "Ascending" }).click();
    },
  },
  "catalog/table/paginated-data-table@page-2": {
    ours: (p) => p.getByRole("button", { name: "Next page" }).click(),
  },
  // One press of Slack's Next slide button: the carousel shows its second card.
  "catalog/card-and-carousel/carousel@scrolled": {
    ours: (p) => p.locator('.sbk-carousel button[aria-label="Next slide"]').click(),
  },
  "catalog/agents/task-card-statuses@expanded": {
    // The pills have no details to show (aria-disabled), so the click changes nothing, in Slack too.
    ours: (p) => p.locator(".sbk-task-card__pill").first().click({ force: true }),
  },
  "catalog/callout/callout@hidden": { ours: (p) => p.click(".sbk-image__toggle") },
  "catalog/callout/callout@menu": {
    ours: async (p) => {
      const menu = await ourTarget(p, { kind: "menu", index: 1 });
      await menu.hover({ force: true });
      await menu.click();
    },
  },
  "catalog/table/basic-data-table@menu": {
    ours: (p) => p.getByRole("button", { name: "More actions", exact: true }).click(),
  },
  "catalog/table/basic-data-table@sort-asc": {
    ours: async (p) => {
      await p.getByRole("button", { name: "Name", exact: true }).click();
      await p.getByRole("menuitemradio", { name: "Ascending" }).click();
    },
  },
  // The interactions recorded with Actions Preview, the same clicks and keys as the package's
  // payload test (actionPayloads.test.tsx INTERACTIONS); the reference was frozen after them. The
  // test's workspace has Slackbot and private-one where the redacted references, and the
  // playground, list User One and channel-one.
  "catalog/actions/all-selects@pick": pick((p) => p.getByPlaceholder("Select an item"), {
    text: "*plain_text option 1*",
  }),
  "catalog/actions/all-selects@pick-static": pick((p) => p.getByPlaceholder("Select an item"), {
    text: "*plain_text option 1*",
  }),
  "catalog/actions/datepickers@pick": pick((p) => p.getByPlaceholder("Select a date").first(), {
    button: /April 15th, 1990/,
  }),
  // By position, as interactions.ts picks it: the list shows only private channels, so a run-wide
  // placeholder ("channel-one") can name a channel it doesn't show.
  "catalog/actions/filtered-conversations-select@pick": pick(
    (p) => p.getByRole("combobox", { name: "Select private conversation", exact: true }),
    { nth: 1 },
  ),
  "catalog/actions/radio-buttons@pick": { ours: (p) => p.getByRole("radio").nth(1).click() },
  // The redaction numbers channels by Slack ID across a capture, and the capture picks the one it
  // names channel-one (interactions.ts).
  "catalog/actions/selects-with-initial-options@pick": pick((p) => p.getByRole("combobox").nth(2), {
    option: /channel-one/,
  }),
  // Recaptured with a click on 12:00 AM, which leaves Slack's field unfocused; Enter would keep it
  // focused and ringed.
  "catalog/actions/timepicker@pick": pick((p) => byValue(p, "1:37 PM"), { option: "12:00 AM" }),
  "catalog/agents/message-feedback@pick": { ours: (p) => p.getByRole("radio").first().click() },
  "catalog/agents/message-feedback@pick-down": {
    ours: (p) => p.getByRole("radio", { name: "Bad Response" }).click(),
  },
  "catalog/container/data-entry-form@pick": pick((p) => p.getByPlaceholder("Select priority"), {
    option: "High",
  }),
  "catalog/input/multi-static-select@pick": multiPick(
    (p) => p.locator(".sbk-input .sbk-select__control").first(),
    { option: "*plain_text option 1*" },
  ),
  "catalog/input/multi-users-select@pick": multiPick(
    (p) => p.locator(".sbk-input .sbk-select__control").first(),
    { option: /User One/ },
  ),
  "catalog/input/radio-buttons@pick": {
    ours: (p) => p.getByRole("radio", { name: "*plain_text option 1*", exact: true }).click(),
  },
  "catalog/input/static-select@pick": pick((p) => p.getByPlaceholder("Select an item"), {
    option: "*plain_text option 1*",
  }),
  "catalog/section/multi-conversations-select@pick": dialogPick("Select conversations", /User One/),
  "catalog/section/multi-static-select@pick": dialogPick("Select options", /plain_text option 0/),
  "catalog/section/overflow@pick": pick(
    (p) => p.getByRole("button", { name: "More options", exact: true }),
    { text: "*plain_text option 1*" },
  ),
  "catalog/section/radio-buttons@pick": {
    ours: (p) => p.getByRole("radio", { name: "*plain_text option 1*", exact: true }).click(),
  },
  "catalog/section/users-select@pick": pick(
    (p) => p.getByRole("combobox", { name: "Select a user", exact: true }),
    { option: /User One/ },
  ),
  "contexts/datetimepicker/actions@pick": pick((p) => byValue(p, "January 1st, 2026"), {
    button: /January 14th, 2026/,
  }),
  "contexts/multi_static_select/accessory@pick": dialogPick("Select items", /^Option 1$/),
  "contexts/multi_users_select/accessory@pick": dialogPick("Select users", /User One/),
  // The probe filters on "slackbot", so no one from the workspace is picked. Redaction numbers the
  // one it picks among everyone the capture shows; ours lists only them (listsPicked).
  "contexts/multi_users_select/accessory@dialog-picked-user": {
    ours: async (p) => {
      await pickInDialog(p, "Select users", MEMBER);
      await p.keyboard.press("Tab");
    },
    listsPicked: true,
  },
  "contexts/multi_users_select/accessory@dialog-found-user": dialogSearch("Select users"),
  "contexts/users_select/actions@typed-user": {
    ours: async (p) => {
      const field = p.getByRole("combobox", { name: "Select a user", exact: true });
      await field.click();
      await searchShownMember(p, field);
    },
  },
  "catalog/section/multi-conversations-select@dialog-found-user":
    dialogSearch("Select conversations"),
  "extra/actions/more-elements@pick": pick(
    (p) => p.getByRole("combobox", { name: "Pick a channel", exact: true }),
    { option: /channel-one/ },
  ),
  "extra/fidelity/channels-select/long-content@pick": pick(
    (p) => p.getByRole("combobox", { name: /^This sentence is here/ }),
    { option: /channel-one/ },
  ),
  "extra/fidelity/multi-users-select/initial-value@typed-user": {
    ours: async (p) => {
      const field = p.getByRole("combobox", { name: "Label", exact: true });
      await field.click();
      await searchShownMember(p, field);
    },
  },
  "extra/fidelity/checkboxes/long-content@pick": {
    ours: (p) => p.getByRole("checkbox").first().click(),
  },
  "extra/fidelity/checkboxes/many-items@uncheck": {
    ours: (p) => p.getByRole("checkbox").first().click(),
  },
  "extra/fidelity/confirm/long-content@pick": pick(
    (p) => p.getByRole("combobox", { name: "Pick a channel", exact: true }),
    { option: /channel-one/ },
  ),
  // The reference picked "Tomorrow": the day after it was captured, which the page's clock reads.
  "extra/fidelity/datetimepicker/empty@pick": {
    ours: async (p) => {
      const [year, month, day] = await p.evaluate(() => {
        const now = new Date();
        return [now.getFullYear(), now.getMonth(), now.getDate()];
      });
      await pick((q) => q.getByPlaceholder("Select a date", { exact: true }), {
        button: new RegExp(calendarDayName(new Date(year, month, day + 1))),
      }).ours(p);
    },
  },
  "extra/fidelity/multi-channels-select/empty@pick": multiPick(
    (p) => p.locator(".sbk-input .sbk-select__control").first(),
    { option: /channel-one/ },
  ),
  "extra/fidelity/multi-conversations-select/initial-value@pick": dialogPick(
    /1 selected/,
    /User One/,
  ),
  "extra/fidelity/option/long-content@pick": pick(
    (p) => p.getByRole("button", { name: "More options", exact: true }),
    { text: /^This sentence is here/ },
  ),
  "extra/fidelity/users-select/long-content@pick": pick(
    (p) => p.getByRole("combobox", { name: /^This sentence is here/ }),
    { option: /User One/ },
  ),
  "extra/input/more-selects@pick": pick(
    (p) => p.getByRole("combobox", { name: "Conversation", exact: true }),
    { option: /User One/ },
  ),
  "extra/modal/required-multi-selects@pick": multiPick(
    (p) => p.locator(".sbk-input .sbk-select__control").first(),
    { option: "Option 1" },
  ),
  // A pointer pick, as the reference's was: after a key press the button the dialog gives focus
  // back to would show keyboard focus, which Slack's doesn't (its meta: `visible: false`).
  "extra/payloads/accessory-multi-selects@pick": {
    ours: async (p) => {
      await p.getByRole("button", { name: "Select channels", exact: true }).click();
      const field = p.getByRole("dialog").getByRole("combobox");
      await field.click();
      await p.getByRole("option").first().click();
      await confirm(p);
    },
  },
  "extra/payloads/pickers@pick": arrowPick((p) => byValue(p, "1:37 PM")),
  "extra/payloads/selects@change-single": pick((p) => p.getByRole("combobox").first(), {
    option: "Bravo",
  }),
  "extra/payloads/selects@keyboard-single": {
    ours: async (p) => {
      await p.getByRole("combobox").first().click();
      await p.keyboard.press("ArrowDown");
      await p.keyboard.press("ArrowDown");
      await p.keyboard.press("Enter");
    },
  },
  "extra/payloads/selects@pick-accessory": pick((p) => p.getByRole("combobox").nth(1), {
    option: "Two",
  }),
};

type Find = (p: Page) => Locator;
/** What a pick clicks once its control is open: an option, a calendar day or menu text. */
/** What to pick in the open list: an option by name or by position (1 is the first), a button or text. */
type Choice =
  | { option: string | RegExp }
  | { nth: number }
  | { button: string | RegExp }
  | { text: string | RegExp };

/** A calendar day button's name, "October 15th, 2026". */
export function calendarDayName(date: Date): string {
  const day = date.getDate();
  const suffix =
    day % 100 >= 11 && day % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][day % 10] ?? "th");
  const month = date.toLocaleString("en-US", { month: "long" });
  return `${month} ${day}${suffix}, ${date.getFullYear()}`;
}

/** A string names a control exactly, as Testing Library matches it; a RegExp matches as written. */
const exact = (name: string | RegExp) => typeof name === "string";

/** Opens a control and clicks one of the choices it shows. */
function pick(opener: Find, choice: Choice): State {
  return {
    ours: async (p) => {
      await opener(p).click();
      if ("option" in choice)
        await p
          .getByRole("option", { name: choice.option, exact: exact(choice.option) })
          .first()
          .click();
      else if ("nth" in choice)
        await p
          .getByRole("option")
          .nth(choice.nth - 1)
          .click();
      else if ("button" in choice)
        await p
          .getByRole("button", { name: choice.button, exact: exact(choice.button) })
          .first()
          .click();
      else
        await p
          .getByText(choice.text, { exact: exact(choice.text) })
          .first()
          .click();
    },
  };
}

/** Picks in a multi-select, whose list stays open after a click, and closes it as the capture does. */
function multiPick(opener: Find, choice: Choice): State {
  return {
    ours: async (p) => {
      await pick(opener, choice).ours(p);
      await p.keyboard.press("Escape");
    },
  };
}

/** Opens a field's list and takes the entry after its value with ArrowDown and Enter. */
function arrowPick(field: Find): State {
  return {
    ours: async (p) => {
      await field(p).click();
      await p.keyboard.press("ArrowDown");
      await p.keyboard.press("Enter");
    },
  };
}

/** Opens a section accessory multi-select's dialog and picks one option in it. */
async function pickInDialog(p: Page, button: string | RegExp, option: RegExp): Promise<void> {
  await p.getByRole("button", { name: button, exact: typeof button === "string" }).click();
  await p.getByRole("dialog").getByRole("combobox").click();
  await p.getByRole("option", { name: option }).first().click();
}

/** A member's name after redaction (redact.ts). */
const MEMBER = /\bUser \w+/;

/**
 * Types a search for the member the probe finds with "slackbot" in the focused `field`. Redaction
 * leaves the typed text and renames the member, "User One" in a capture that shows no one else and
 * "User Five" in one that shows four before them. Ours lists the members the reference shows
 * (compare.ts), so it searches for the first one in its list, and its field then shows the text the
 * reference shows.
 */
async function searchShownMember(p: Page, field: Locator) {
  const member = p.getByRole("option", { name: MEMBER }).first();
  const name = MEMBER.exec(await member.innerText())?.[0] ?? "";
  await p.keyboard.type(name);
  await p.getByRole("option", { name }).waitFor();
  await field.evaluate((input: HTMLInputElement) => {
    input.value = "slackbot";
  });
}

/** Searches a section accessory multi-select's dialog for that member. */
function dialogSearch(button: string): State {
  return {
    ours: async (p) => {
      await p.getByRole("button", { name: button, exact: true }).click();
      const field = p.getByRole("dialog").getByRole("combobox");
      await field.click();
      await searchShownMember(p, field);
    },
  };
}

/** Picks one option in a section accessory multi-select's dialog and confirms it. */
function dialogPick(button: string | RegExp, option: RegExp): State {
  return {
    ours: async (p) => {
      await pickInDialog(p, button, option);
      await confirm(p);
    },
  };
}

/**
 * Presses the dialog's Confirm. A multi-select's list stays open after a pick and can cover the
 * button at the mobile width; the package's payload test presses it with an event, and so does this.
 */
const confirm = (p: Page) =>
  p.getByRole("button", { name: "Confirm", exact: true }).dispatchEvent("click");

/** The input showing a value, as Testing Library's getByDisplayValue finds it. */
const byValue = (p: Page, value: string) =>
  p
    .locator("input")
    .filter({ visible: true })
    .and(p.locator(`[value="${value}"]`));

/**
 * The open states, replayed on any fixture: each opens the fixture's FIRST control of its kind,
 * in document order, so a capture must open that same control in the Builder (capture.js does).
 */
const OPENERS = {
  /** A select, multi-select, time list, datepicker or datetime picker calendar, or overflow menu. */
  open: [
    ".sbk-select__control",
    ".sbk-timepicker__control",
    ".sbk-datepicker__input",
    ".sbk-overflow button",
  ].join(", "),
  /**
   * The first button or icon button with a `confirm`. Slack's capture clicks its first `c-button`,
   * which an icon button without one isn't; ours tries each in order until a dialog opens.
   */
  confirm: ".sbk-button, .sbk-icon-button",
  /** A section accessory's multi-select, which opens Slack's selection dialog. */
  dialog: ".sbk-section__accessory .sbk-select__control",
} as const;

/**
 * Whether the reference's first field (outside its popovers) was captured with a focus ring. A
 * checkbox or radio button before it isn't the field that was opened.
 */
function referenceFieldFocused(reference: Page): Promise<boolean> {
  return reference.evaluate(() => {
    const field = [...document.querySelectorAll<HTMLInputElement>("#sbk-reference input")].find(
      (input) =>
        !input.closest("[data-sbk-layer]") && input.type !== "checkbox" && input.type !== "radio",
    );
    return !!field && getComputedStyle(field).boxShadow !== "none";
  });
}

export const OPEN_STATES: Record<keyof typeof OPENERS, State> = {
  open: {
    ours: async (p, reference) => {
      const opener = p.locator(OPENERS.open).first();
      await opener.click();
      // capture.js opens a time picker or date field with scripted events, so most references
      // show it unfocused (no ring, the text not selected), where a real click focuses ours, as it
      // does Slack's (contexts/datepicker/actions@keyboard). One opened with a real click shows
      // Slack's ring on its input. Follow the reference: take the focus off ours (the list or
      // calendar stays open) unless the reference's field has the ring.
      const scripted = ".sbk-timepicker__control, .sbk-datepicker__input";
      if (reference && (await opener.evaluate((el, s) => el.matches(s), scripted)))
        if (!(await referenceFieldFocused(reference)))
          await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    },
  },
  confirm: {
    ours: async (p) => {
      const dialog = p.locator('[role="alertdialog"]');
      for (const button of await p.locator(OPENERS.confirm).all()) {
        await button.click();
        if (await dialog.isVisible()) return;
        await dialog.waitFor({ timeout: 500 }).catch(() => {});
        if (await dialog.isVisible()) return;
      }
      throw new Error("no button of ours opens a confirm dialog");
    },
  },
  dialog: { ours: (p) => p.locator(OPENERS.dialog).first().click() },
};

/** Our control at a target address (targets.ts), in the message or view, or in an open layer. */
export async function ourTarget(page: Page, { kind, index }: Target): Promise<ElementHandle> {
  const handle = await page.evaluateHandle(findTarget, [OURS[kind], index, ourRoot(kind)] as [
    string,
    number,
    string | null,
  ]);
  const el = handle.asElement();
  if (!el) throw new Error(`our rendering has no ${kind}-${index}`);
  return el as ElementHandle;
}

/** Whether keyboard focus, as `:focus-visible` matches it, is on the element or inside it. */
const keyboardFocused = (el: ElementHandle) =>
  el.evaluate((node) => {
    const active = document.activeElement;
    return !!active && node.contains(active) && active.matches(":focus-visible");
  });

/**
 * Moves the pointer over the host of a control that still only shows on hover, and on to the control,
 * without scrolling. False, with nothing done, when the control shows already.
 */
async function movedOverHost(page: Page, el: ElementHandle): Promise<boolean> {
  const path = await el.evaluate((node) => {
    const bar = (node as Element).closest(".sbk-hover-actions");
    const host = bar?.closest(".sbk-hover-actions-host");
    if (!bar || !host || getComputedStyle(bar).pointerEvents !== "none") return null;
    return [host, node as Element].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    });
  });
  for (const { x, y } of path ?? []) await page.mouse.move(x, y);
  return path !== null;
}

/**
 * Holds real input on our control, as capture.js holds it on Slack's: the pointer resting on it,
 * or keyboard focus. Focus goes where a scripted focus puts it (the control, or its first focusable
 * descendant); after a Tab press, as in the Builder, a scripted focus matches `:focus-visible`.
 */
export function inputState({ input, target }: InputState): State {
  if (input === "hover")
    return {
      keepPointer: true,
      ours: async (p) => {
        const el = await ourTarget(p, target);
        // capture.js brings the control into view as little as it can (`nearest`) before pointing
        // at it; Playwright's own scroll goes further, so a control a scroller hides (a chart's menu
        // button in a narrow message) would end up somewhere else.
        await el.evaluate((node) =>
          (node as Element).scrollIntoView({ block: "nearest", inline: "nearest" }),
        );
        // An image's or chart's menu button takes the pointer only once its host is hovered, so the
        // first move, past the actionability checks, hovers the host and the second the button.
        await el.hover({ force: true });
        // The buttons of a small image stick out beside it, where that move misses the host. The
        // pointer then goes over the image itself: hover() would scroll the container to the part of
        // the button it cuts off (extra/home/container-images@hover-menu-1).
        if (await movedOverHost(p, el)) return;
        await el.hover();
      },
    };
  return {
    ours: async (p) => {
      const el = await ourTarget(p, target);
      // As capture.js does, the browser scrolls to what takes focus, from an unscrolled page: a
      // control a container cuts off (a chart's menu button in a narrow message) ends up where a
      // user's Tab puts it (catalog/data-visualization/area-multi-series@focus-menu-1+mobile). The
      // Tab below can scroll to the control after it, and focusing what already has focus scrolls
      // nothing.
      const focus = () =>
        el.evaluate((node) => {
          const FOCUSABLE =
            'input, textarea, select, button, a[href], [tabindex], [contenteditable="true"]';
          const el = node as Element;
          const into = el.matches(FOCUSABLE) ? el : (el.querySelector(FOCUSABLE) ?? el);
          for (const e of document.querySelectorAll("*"))
            if (e.scrollLeft || e.scrollTop) e.scrollTo({ left: 0, top: 0, behavior: "instant" });
          if (document.activeElement === into) (into as HTMLElement).blur();
          (into as HTMLElement).focus();
        });
      await focus();
      if (await keyboardFocused(el)) return;
      await p.keyboard.press("Tab");
      await focus();
      if (!(await keyboardFocused(el)))
        throw new Error(`our ${target.kind}-${target.index} took focus without :focus-visible`);
    },
  };
}

/** Presses a modal's submit with its fields as the payload leaves them. */
export const SUBMIT_ERRORS: State = {
  ours: async (p) => (await ourTarget(p, { kind: "submit", index: 1 })).click(),
};

/** Scrolls the first horizontal scroll container that overflows fully to the right. */
export const SCROLLED_END: State = { ours: scrollOursToEnd };

/** The control the pointer rests on after `steps`: the last step that moves it is a hover. */
function hoveredLast(steps: Step[]): TargetSpec | undefined {
  const moved = steps.findLast(
    (s) => "hover" in s || "press" in s || "click" in s || "scroll" in s || "leave" in s,
  );
  return moved && "hover" in moved ? moved.hover : undefined;
}

/**
 * The replay for a reference, whatever theme and width it was captured at, or undefined. `probes`
 * are the behaviour probes (probes.ts); one with `snapshot` replays its steps, unless STATES has
 * steps of our own for it.
 */
export function stateFor(name: string, probes?: Map<string, Probe>): State | undefined {
  const { fixture, interaction } = parseReferenceName(name);
  if (!interaction) return undefined;
  const input = parseInputState(interaction);
  if (input) return inputState(input);
  if (interaction === "submit-errors") return SUBMIT_ERRORS;
  if (interaction === "scrolled-end") return SCROLLED_END;
  const own = STATES[`${fixture}@${interaction}`];
  if (own) return own;
  const steps = probes && probeSnapshots(probes).get(`${fixture}@${interaction}`);
  if (steps) {
    // A hover is part of the state until a click, scroll or leave moves the pointer; a wait or a key
    // after it (hover → wait for the tooltip → snapshot) leaves it where it is.
    const hovered = hoveredLast(steps);
    const last = steps.at(-1);
    const pressed = last !== undefined && "press" in last;
    return {
      ours: (p) => runSteps(p, steps),
      keepPointer: hovered !== undefined || pressed,
      ...(pressed && { pressed }),
      ...(typeof hovered === "string" && { hovered }),
    };
  }
  return interaction in OPEN_STATES ? OPEN_STATES[interaction as keyof typeof OPENERS] : undefined;
}
