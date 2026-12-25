/**
 * The fixture-specific interactions `bun run capture` performs in Block Kit Builder by itself,
 * keyed `<fixture>@<interaction>`: the steps that reach the state, as a behaviour probe's (probes.ts
 * `Step`), with trusted input. A reference of an interaction listed here needs no person.
 *
 * They do in Slack's preview what states.ts STATES does on ours. Steps point at controls by their
 * address (targets.ts) rather than by name, and members and channels by the placeholder import.ts
 * redacts them to: Slack lists the workspace's own, whose names stay out of the repository. A
 * datetimepicker is two fields in Slack's preview, its date and its time.
 */
import type { Step } from "./probes";
import { calendarDayName } from "./states";

/**
 * An option of the open list: the nth, or a member or channel by the placeholder import.ts gives it
 * ("channel-one", "User One"), which capture.js finds by its Slack ID.
 */
const option = (which: number | string): Step =>
  typeof which === "number"
    ? { click: `option-${which}` }
    : { click: { role: "option", name: which } };

/** Opens a field and clicks an option. */
const pick = (field: string, which: number | string): Step[] => [{ click: field }, option(which)];

/** Picks in a multi-select, whose list stays open after a pick, and closes the list with Escape. */
const multiPick = (field: string, which: number | string): Step[] => [
  ...pick(field, which),
  { key: "Escape" },
];

/**
 * Opens a section accessory's multi-select dialog, opens its list (the dialog opens with it closed,
 * a combobox named after the placeholder), picks an option and confirms. Tab closes the list first:
 * at the mobile width it covers Confirm.
 */
const dialogPick = (field: string, placeholder: string, which: number | string): Step[] => [
  { click: field },
  { click: { role: "combobox", name: placeholder } },
  option(which),
  { key: "Tab" },
  { click: "confirm-1" },
];

/** Opens a date field and clicks a day of its calendar, "Sunday, April 15th, 1990" in Slack's. */
const day = (field: string, date: Date): Step[] => [
  { click: field },
  {
    click: {
      role: "button",
      name: `${date.toLocaleString("en-US", { weekday: "long" })}, ${calendarDayName(date)}`,
    },
  },
];

export const INTERACTIONS: Record<string, Step[]> = {
  "catalog/agents/plan@expanded": [{ click: "pill-1" }],
  "catalog/agents/plan-error@expanded": [{ click: "pill-1" }],
  "catalog/agents/plan@tasks-collapsed": [
    { click: "pill-1" },
    { click: "task-1" },
    { click: "task-2" },
    { click: "task-3" },
  ],
  "catalog/agents/task-card@expanded": [{ click: "pill-1" }],
  // The pills have no details to show (aria-disabled), so the click changes nothing.
  "catalog/agents/task-card-statuses@expanded": [{ click: "pill-1" }],
  "catalog/container/collapsible@collapsed": [{ click: "collapse-1" }],
  "catalog/data-visualization/area-multi-series@menu": [{ click: "menu-1" }],
  "catalog/table/simple-table@actions": [{ hover: { role: "cell", name: "Datum 1" } }],
  "catalog/image/title@hidden": [{ click: "expand-1" }],
  "catalog/image/no-title@hidden": [{ click: "expand-1" }],
  "catalog/callout/callout@hidden": [{ click: "expand-1" }],
  // Slack draws the image's More actions only while the image is hovered.
  "catalog/callout/callout@menu": [
    { hover: { role: "group", name: "Image" } },
    { hover: "menu-1" },
    { click: "menu-1" },
  ],
  // One press of the right arrow (Next slide): the second card shows. Until December 2026 Slack's
  // carousel scrolled sideways and this scrolled it by script, 356px (the Mobile preview's arrow
  // took focus but didn't scroll); the one-card carousel moves on a click like any other button.
  // states.ts replays it on ours.
  "catalog/card-and-carousel/carousel@scrolled": [{ click: "arrow-2" }],
  // The table's own More actions, in its header (not the message toolbar's `menu`), shown on hover.
  "catalog/table/basic-data-table@menu": [
    { hover: "column-1" },
    { click: { role: "button", name: "More actions" } },
  ],
  "catalog/table/basic-data-table@sort-asc": [
    { click: "column-1" },
    { click: { role: "menuitemradio", name: "Ascending" } },
  ],
  "catalog/table/numeric-sort-data-table@sort-asc": [
    { click: "column-2" },
    { click: { role: "menuitemradio", name: "Ascending" } },
  ],
  "catalog/table/paginated-data-table@page-2": [{ click: "page-4" }],

  "catalog/actions/all-selects@pick": pick("field-4", 2),
  "catalog/actions/all-selects@pick-static": pick("field-4", 2),
  "catalog/actions/datepickers@pick": day("field-1", new Date(1990, 3, 15)),
  // By position: the list shows only private channels, and "channel-one" is ranked across the whole
  // run, so it can name a channel this list doesn't show. states.ts picks ours the same way.
  "catalog/actions/filtered-conversations-select@pick": pick("field-1", 1),
  "catalog/actions/radio-buttons@pick": [{ click: "radio-2" }],
  "catalog/actions/selects-with-initial-options@pick": pick("field-3", "channel-one"),
  // A click on 12:00 AM leaves Slack's field unfocused; Enter would keep it focused and ringed.
  "catalog/actions/timepicker@pick": [
    { click: "field-1" },
    { click: { role: "option", name: "12:00 AM" } },
  ],
  "catalog/agents/message-feedback@pick": [{ click: "feedback-1" }],
  "catalog/agents/message-feedback@pick-down": [{ click: "feedback-2" }],
  "catalog/container/data-entry-form@pick": pick("field-1", 2),
  "catalog/input/multi-static-select@pick": multiPick("field-1", 2),
  "catalog/input/multi-users-select@pick": multiPick("field-1", "User One"),
  "catalog/input/radio-buttons@pick": [{ click: "radio-2" }],
  "catalog/input/static-select@pick": pick("field-1", 2),
  "catalog/section/multi-conversations-select@pick": dialogPick(
    "field-1",
    "Select conversations",
    "User One",
  ),
  "catalog/section/multi-static-select@pick": dialogPick("field-1", "Select options", 1),
  "catalog/section/overflow@pick": [{ click: "overflow-1" }, { click: "menuitem-2" }],
  "catalog/section/radio-buttons@pick": [{ click: "radio-2" }],
  "catalog/section/users-select@pick": pick("field-1", "User One"),
  "contexts/datetimepicker/actions@pick": day("field-1", new Date(2026, 0, 14)),
  "contexts/multi_static_select/accessory@pick": dialogPick("field-1", "Select items", 1),
  "contexts/multi_users_select/accessory@pick": dialogPick("field-1", "Select users", "User One"),
  "extra/actions/more-elements@pick": pick("field-2", "channel-one"),
  "extra/fidelity/channels-select/long-content@pick": pick("field-2", "channel-one"),
  "extra/fidelity/checkboxes/long-content@pick": [{ click: "checkbox-1" }],
  "extra/fidelity/checkboxes/many-items@uncheck": [{ click: "checkbox-1" }],
  "extra/fidelity/confirm/long-content@pick": pick("field-2", "channel-one"),
  // "Tomorrow", the day after the capture, as ours picks it from the page's clock. capture.js names
  // the day when the step runs, so a run that crosses midnight still picks the right one.
  "extra/fidelity/datetimepicker/empty@pick": [
    { click: "field-3" },
    { click: { role: "button", name: "today+1" } },
  ],
  // The confirm is on the second icon button; the scripted @confirm presses the first button.
  "extra/fidelity/icon-button/mixed@confirm": [{ click: "icon-2" }],
  "extra/fidelity/multi-channels-select/empty@pick": multiPick("field-1", "channel-one"),
  "extra/fidelity/option/long-content@pick": [{ click: "overflow-1" }, { click: "menuitem-1" }],
  "extra/fidelity/users-select/long-content@pick": pick("field-2", "User One"),
  "extra/modal/required-multi-selects@pick": multiPick("field-1", 1),
  "extra/input/more-selects@pick": pick("field-1", "User One"),
  "extra/fidelity/multi-conversations-select/initial-value@pick": dialogPick(
    "field-1",
    "Select conversations",
    "User One",
  ),
  "extra/payloads/accessory-multi-selects@pick": dialogPick(
    "field-1",
    "Select channels",
    "channel-one",
  ),
  // The time after 1:37 PM, with ArrowDown and Enter.
  "extra/payloads/pickers@pick": [{ click: "field-2" }, { key: "ArrowDown" }, { key: "Enter" }],
  "extra/payloads/selects@change-single": pick("field-1", 2),
  "extra/payloads/selects@keyboard-single": [
    { click: "field-1" },
    { key: "ArrowDown" },
    { key: "ArrowDown" },
    { key: "Enter" },
  ],
  "extra/payloads/selects@pick-accessory": pick("field-2", 2),
};
