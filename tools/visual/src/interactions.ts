/**
 * The fixture-specific interactions `bun run capture` performs in Block Kit Builder by itself,
 * keyed `<fixture>@<interaction>`: the steps that reach the state, as a behaviour probe's (probes.ts
 * `Step`), with trusted input. A reference of an interaction listed here needs no person.
 *
 * They do in Slack's preview what states.ts STATES does on ours. Steps point at controls by their
 * address (targets.ts) rather than by name: Slack lists the workspace's own members and channels,
 * which the references redact in the order they show them (the first user is User One), so the
 * first option is the one ours picks by its redacted name. A datetimepicker is two fields in Slack's
 * preview, its date and its time.
 */
import type { Step } from "./probes";
import { calendarDayName } from "./states";

/** Opens a field and clicks its nth option. */
const pick = (field: string, option: number): Step[] => [
  { click: field },
  { click: `option-${option}` },
];

/** Opens a section accessory's multi-select dialog, picks its first option and confirms. */
const dialogPick = (field: string): Step[] => [
  { click: field },
  { click: "option-1" },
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
  "catalog/image/title@hidden": [{ click: "expand-1" }],
  "catalog/image/no-title@hidden": [{ click: "expand-1" }],
  "catalog/callout/callout@hidden": [{ click: "expand-1" }],
  "catalog/callout/callout@menu": [{ hover: "menu-1" }, { click: "menu-1" }],
  "catalog/card-and-carousel/carousel@scrolled": [{ click: "arrow-2" }],
  "catalog/table/basic-data-table@menu": [{ hover: "column-1" }, { click: "menu-1" }],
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
  "catalog/actions/filtered-conversations-select@pick": pick("field-1", 1),
  "catalog/actions/radio-buttons@pick": [{ click: "radio-2" }],
  "catalog/actions/selects-with-initial-options@pick": pick("field-3", 1),
  // A click on 12:00 AM leaves Slack's field unfocused; Enter would keep it focused and ringed.
  "catalog/actions/timepicker@pick": [
    { click: "field-1" },
    { click: { role: "option", name: "12:00 AM" } },
  ],
  "catalog/agents/message-feedback@pick": [{ click: "feedback-1" }],
  "catalog/container/data-entry-form@pick": pick("field-1", 2),
  "catalog/input/multi-static-select@pick": pick("field-1", 2),
  "catalog/input/multi-users-select@pick": pick("field-1", 1),
  "catalog/input/radio-buttons@pick": [{ click: "radio-2" }],
  "catalog/input/static-select@pick": pick("field-1", 2),
  "catalog/section/multi-conversations-select@pick": dialogPick("field-1"),
  "catalog/section/multi-static-select@pick": dialogPick("field-1"),
  "catalog/section/overflow@pick": [{ click: "overflow-1" }, { click: "menuitem-2" }],
  "catalog/section/radio-buttons@pick": [{ click: "radio-2" }],
  "catalog/section/users-select@pick": pick("field-1", 1),
  "contexts/datetimepicker/actions@pick": day("field-1", new Date(2026, 0, 14)),
  "contexts/multi_static_select/accessory@pick": dialogPick("field-1"),
  "contexts/multi_users_select/accessory@pick": dialogPick("field-1"),
  "extra/actions/more-elements@pick": pick("field-2", 1),
  "extra/fidelity/channels-select/long-content@pick": pick("field-2", 1),
  "extra/fidelity/checkboxes/long-content@pick": [{ click: "checkbox-1" }],
  "extra/fidelity/confirm/long-content@pick": pick("field-2", 1),
  // "Tomorrow", the day after the capture, as ours picks it from the page's clock.
  "extra/fidelity/datetimepicker/empty@pick": day(
    "field-3",
    new Date(new Date().setDate(new Date().getDate() + 1)),
  ),
  "extra/fidelity/multi-channels-select/empty@pick": pick("field-1", 1),
  "extra/fidelity/option/long-content@pick": [{ click: "overflow-1" }, { click: "menuitem-1" }],
  "extra/fidelity/users-select/long-content@pick": pick("field-2", 1),
  "extra/modal/required-multi-selects@pick": pick("field-1", 1),
  "extra/payloads/accessory-multi-selects@pick": dialogPick("field-1"),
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
