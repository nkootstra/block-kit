/**
 * Which facts each group of interaction tests (../interaction/*.browser.ts) asserts
 * against Slack's values, by its top-level `describe` title. The generator fails when a title here
 * isn't in the test files, or they have a group this doesn't list, so the mapping can't
 * silently drift.
 */
import type { FactKind, StateId, Theme, Width } from "./axes";

export interface TestFacts {
  components: string[];
  states: StateId[];
  facts: FactKind[];
  /** Light only unless listed; facts that don't vary by theme ignore it. */
  themes?: Theme[];
  widths?: Width[];
}

const BOTH: Theme[] = ["light", "dark"];
const SELECTS = ["static_select", "external_select", "multi_static_select"];
const DIRECTORY = ["users_select", "conversations_select", "channels_select", "multi_users_select"];
const TEXT_INPUTS = [
  "plain_text_input",
  "email_text_input",
  "url_text_input",
  "number_input",
  "rich_text_input",
];

/**
 * Groups whose facts lie outside the inventory's axes (touch screens, print, copied text, forced colours, a page's
 * security policy, an app's own styles): they hold the package to platform conventions, not to a
 * Builder state.
 */
export const OUTSIDE_AXES = [
  "the badge of an app's message",
  "server-rendered blocks on a page that forbids inline styles",
  "a server-rendered chart before it hydrates",
  "chart first paint",
  "chart in the accessibility tree",
  "what a print keeps of backgrounds",
  "the edge of a message's filled buttons in forced colors",
  "the current page of a data table in forced colors",
  "focus in forced-colours mode",
  "hover on touch screens",
  "double-tap zoom",
  "states in forced colors",
  "field text on touch screens",
  "rich text with a direction of its own",
  "in an app that indents its text",
  "right-to-left text on a left-to-right page",
  "on a right-to-left page",
  "the edge of a dialog's filled buttons in forced colors",
  "a person's profile card",
  "copied text",
];

export const INTERACTION_TESTS: Record<string, TestFacts[]> = {
  "plan and task_card toggle pill": [
    { components: ["plan", "task_card"], states: ["hover", "focus-visible"], facts: ["styles"] },
  ],
  "plan tasks": [{ components: ["plan"], states: ["focus-visible"], facts: ["styles"] }],
  "number input": [{ components: ["number_input"], states: ["default"], facts: ["behaviour"] }],
  "status icon colors": [
    { components: ["plan", "task_card"], states: ["default"], facts: ["styles"], themes: BOTH },
  ],
  "status icon drawings": [
    { components: ["plan", "task_card"], states: ["default"], facts: ["styles"] },
  ],
  "alert colors": [{ components: ["alert"], states: ["default"], facts: ["styles"], themes: BOTH }],
  "alert icon drawings": [{ components: ["alert"], states: ["default"], facts: ["styles"] }],
  "data table and caret icon drawings": [
    {
      components: ["data_table", "plan", "carousel", "container"],
      states: ["default"],
      facts: ["styles"],
    },
  ],
  checkboxes: [
    {
      components: ["checkboxes"],
      states: ["default", "hover", "pressed", "selected"],
      facts: ["styles"],
    },
  ],
  "option spacing": [
    {
      components: ["checkboxes", "radio_buttons"],
      states: ["default", "many-items"],
      facts: ["styles"],
    },
  ],
  "radio buttons": [
    { components: ["radio_buttons"], states: ["selected"], facts: ["styles"], themes: BOTH },
  ],
  "option descriptions": [
    {
      components: ["checkboxes", "radio_buttons"],
      states: ["mixed"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "directory select rows": [
    { components: DIRECTORY, states: ["open"], facts: ["styles"], themes: BOTH },
    { components: DIRECTORY, states: ["many-items"], facts: ["behaviour"] },
  ],
  "a link button's address": [
    { components: ["tooltip"], states: ["hover"], facts: ["styles"], themes: BOTH },
  ],
  "a long label on a dialog's buttons": [
    { components: ["confirm"], states: ["open"], facts: ["styles"] },
    { components: ["modal-frame"], states: ["default"], facts: ["styles"] },
  ],
  "the fill of an outline button": [
    {
      components: ["overflow", "file_input", "confirm", "modal-frame"],
      states: ["default", "hover", "focus-visible"],
      facts: ["styles"],
    },
  ],
  "a dialog's focused button under the pointer": [
    { components: ["confirm", "modal-frame"], states: ["focus-visible"], facts: ["styles"] },
  ],
  "directory icon drawings": [{ components: DIRECTORY, states: ["open"], facts: ["styles"] }],
  "redrawn icon drawings": [
    {
      components: [
        "feedback_buttons",
        "icon_button",
        "file_input",
        "input",
        "multi_users_select",
        "markdown",
        "image",
        "data_visualization",
        "channels_select",
        "rich_text.citation",
        "rich_text.canvas",
        "rich_text.file",
        "rich_text.message_mention",
      ],
      states: ["default"],
      facts: ["styles"],
    },
    { components: ["feedback_buttons"], states: ["selected"], facts: ["styles"] },
    { components: ["modal-frame"], states: ["default"], facts: ["styles"] },
    { components: ["data_table", "data_visualization"], states: ["open"], facts: ["styles"] },
    { components: ["card"], states: ["hover"], facts: ["styles"] },
  ],
  tags: [
    {
      components: ["rich_text.tag"],
      states: ["default"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "color swatches": [
    {
      components: ["rich_text.color"],
      states: ["default"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "quote bars": [
    {
      components: ["rich_text.rich_text_quote"],
      states: ["default"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "citations of an app, a message and a memory": [
    {
      components: ["rich_text.citation"],
      states: ["default", "hover"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "the card of a citation": [
    { components: ["rich_text.citation"], states: ["hover"], facts: ["behaviour", "styles"] },
  ],
  "an emoji on its line": [
    { components: ["rich_text.emoji"], states: ["default"], facts: ["styles"] },
  ],
  "a message of only emoji": [
    { components: ["rich_text.emoji"], states: ["default"], facts: ["styles"] },
  ],
  "the weight of bold text": [
    { components: ["markdown", "card"], states: ["mixed"], facts: ["styles"] },
  ],
  "preformatted blocks": [
    { components: ["rich_text.rich_text_preformatted"], states: ["mixed"], facts: ["styles"] },
  ],
  "mentions that link to a URL": [
    {
      components: ["rich_text.attachment_mention", "rich_text.work_object_mention"],
      states: ["default"],
      facts: ["styles"],
    },
  ],
  "a mention of a user an LLM made up": [
    {
      components: ["rich_text.user"],
      states: ["default"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "lists with a border": [
    { components: ["rich_text.rich_text_list"], states: ["default"], facts: ["styles"] },
  ],
  client_highlight: [
    {
      components: ["rich_text.text", "rich_text.link", "rich_text.user"],
      states: ["default"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "numbered lists": [
    { components: ["rich_text.rich_text_list"], states: ["default"], facts: ["styles"] },
  ],
  bullets: [{ components: ["rich_text"], states: ["default"], facts: ["styles"] }],
  "inline code": [{ components: ["markdown", "section"], states: ["default"], facts: ["styles"] }],
  "a truncated link": [
    {
      components: ["rich_text.link"],
      states: ["default"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  links: [
    { components: ["rich_text.link"], states: ["focus-visible"], facts: ["styles"] },
    {
      components: [
        "rich_text.citation",
        "rich_text.canvas",
        "rich_text.list_record",
        "rich_text.work_object_mention",
      ],
      states: ["hover"],
      facts: ["styles"],
      themes: BOTH,
    },
    { components: ["rich_text.message_mention"], states: ["hover"], facts: ["styles"] },
  ],
  videos: [{ components: ["video"], states: ["focus-visible"], facts: ["styles"] }],
  "video icon drawings": [{ components: ["video"], states: ["default"], facts: ["styles"] }],
  "calendar arrow drawings": [{ components: ["datepicker"], states: ["open"], facts: ["styles"] }],
  "a slack_file next to the same image by URL": [
    { components: ["image"], states: ["default"], facts: ["styles"] },
  ],
  "the size of an image": [{ components: ["image"], states: ["default"], facts: ["styles"] }],
  "the alt text of an image in a container of a message": [
    { components: ["image"], states: ["hover"], facts: ["styles"] },
  ],
  "images in a view": [
    { components: ["image", "context"], states: ["default"], facts: ["styles"] },
  ],
  "image outline": [
    { components: ["image"], states: ["default"], facts: ["styles"], themes: BOTH },
  ],
  "image caret drawings": [
    { components: ["image"], states: ["default", "toggled"], facts: ["styles"] },
  ],
  "image and video carets": [
    { components: ["image", "video"], states: ["default"], facts: ["styles"], themes: BOTH },
  ],
  "select and time picker triggers": [
    {
      components: ["static_select", "timepicker"],
      states: ["hover", "pressed", "open"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "multi-select section accessory": [
    {
      components: ["select-dialog"],
      states: ["open", "selected"],
      facts: ["styles"],
      themes: BOTH,
    },
    { components: ["select-dialog"], states: ["open", "selected"], facts: ["behaviour"] },
  ],
  "option group labels": [{ components: ["option_group"], states: ["open"], facts: ["styles"] }],
  "static select list": [{ components: ["static_select"], states: ["open"], facts: ["styles"] }],
  "select list states": [
    { components: SELECTS, states: ["open"], facts: ["styles", "behaviour"] },
    { components: ["option_group"], states: ["open"], facts: ["styles"] },
    { components: ["multi_static_select"], states: ["selected"], facts: ["styles"] },
  ],
  "time picker list": [
    { components: ["timepicker"], states: ["open", "selected"], facts: ["styles", "behaviour"] },
  ],
  "multi-select chips": [
    { components: ["multi_static_select"], states: ["selected"], facts: ["styles", "behaviour"] },
  ],
  // Holds the nested "code block copy control" group.
  transitions: [
    { components: ["button", "modal-frame", "carousel"], states: ["default"], facts: ["motion"] },
    { components: ["rich_text.rich_text_preformatted"], states: ["default"], facts: ["motion"] },
    {
      components: ["rich_text.rich_text_preformatted"],
      states: ["hover", "focus-visible"],
      facts: ["behaviour"],
    },
  ],
  "copy buttons": [
    {
      components: ["rich_text.rich_text_preformatted"],
      states: ["default", "hover", "pressed"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "input hints": [{ components: ["input"], states: ["default"], facts: ["styles"], themes: BOTH }],
  "input label": [
    {
      components: ["input", "plain_text_input", "static_select", "datepicker", "timepicker"],
      states: ["default"],
      facts: ["behaviour"],
    },
  ],
  "optional label": [{ components: ["input"], states: ["default"], facts: ["styles"] }],
  "input field metrics": [
    {
      components: ["input", "plain_text_input", "datepicker", "modal-frame"],
      states: ["default"],
      facts: ["styles"],
    },
  ],
  "invalid inputs": [
    { components: TEXT_INPUTS, states: ["validation-error"], facts: ["styles"], themes: BOTH },
  ],
  "text input limits": [
    {
      components: ["plain_text_input"],
      states: ["long-content", "validation-error"],
      facts: ["styles"],
      themes: BOTH,
    },
    { components: ["plain_text_input"], states: ["long-content"], facts: ["behaviour"] },
  ],
  "data table sort arrow": [
    { components: ["data_table"], states: ["selected"], facts: ["styles"] },
  ],
  "data table column header": [
    { components: ["data_table"], states: ["default"], facts: ["styles"] },
  ],
  "data table pager": [{ components: ["data_table"], states: ["many-items"], facts: ["styles"] }],
  "data table cell text": [
    { components: ["data_table"], states: ["long-content"], facts: ["styles"] },
  ],
  "data table filter": [{ components: ["data_table"], states: ["mixed"], facts: ["styles"] }],
  "data table view button": [
    { components: ["data_table"], states: ["focus-visible"], facts: ["styles"], themes: BOTH },
  ],
  "an auth provider's cut-off texts": [
    { components: ["auth_provider"], states: ["long-content"], facts: ["behaviour"] },
  ],
  "card icon": [{ components: ["card"], states: ["mixed"], facts: ["styles"] }],
  "card hero image": [{ components: ["card"], states: ["mixed"], facts: ["styles"] }],
  "card slack icon drawings": [
    { components: ["slack_icon"], states: ["mixed"], facts: ["styles"] },
  ],
  "salesforce data field": [
    { components: ["rich_text.salesforce_data_field"], states: ["default"], facts: ["styles"] },
  ],
  "salesforce cloud drawing": [
    { components: ["rich_text.salesforce_data_field"], states: ["default"], facts: ["styles"] },
  ],
  "an error in a collapsed container": [
    { components: ["container"], states: ["default"], facts: ["behaviour"] },
  ],
  "a layout's rows": [{ components: ["layout"], states: ["mixed"], facts: ["styles"] }],
  "context rows": [{ components: ["context"], states: ["long-content"], facts: ["styles"] }],
  "card subtitle": [{ components: ["card"], states: ["mixed"], facts: ["styles"] }],
  "overflow menu": [{ components: ["overflow"], states: ["open"], facts: ["styles", "behaviour"] }],
  "popovers in a narrow window": [
    {
      components: ["static_select", "timepicker", "datepicker", "overflow"],
      states: ["open"],
      facts: ["behaviour"],
    },
  ],
  "a table of more than ten rows": [
    {
      components: ["table"],
      states: ["hover", "focus-visible", "open"],
      facts: ["behaviour"],
    },
  ],
  "table actions": [
    {
      components: ["table"],
      states: ["hover", "focus-visible"],
      facts: ["styles"],
      themes: BOTH,
      widths: ["desktop", "mobile"],
    },
  ],
  "chart actions menu": [
    {
      components: ["data_visualization", "image"],
      states: ["open"],
      facts: ["styles"],
      themes: BOTH,
    },
    { components: ["data_visualization", "image"], states: ["open"], facts: ["behaviour"] },
  ],
  "chart and image menu button states": [
    { components: ["data_visualization"], states: ["hover"], facts: ["styles"], themes: BOTH },
    { components: ["image"], states: ["hover", "pressed"], facts: ["styles"], themes: BOTH },
  ],
  "chart and image menu items": [
    {
      components: ["data_visualization"],
      states: ["open", "disabled"],
      facts: ["styles"],
      themes: BOTH,
    },
    { components: ["chart-table-modal"], states: ["open"], facts: ["styles"], themes: BOTH },
    { components: ["chart-table-modal"], states: ["open"], facts: ["behaviour"] },
  ],
  "chart palette": [
    { components: ["data_visualization"], states: ["many-items"], facts: ["styles"], themes: BOTH },
  ],
  "chart hover": [
    {
      components: ["data_visualization"],
      states: ["default", "hover"],
      facts: ["styles"],
      themes: BOTH,
    },
    { components: ["data_visualization"], states: ["hover"], facts: ["behaviour"] },
  ],
  "chart hover after one jump out": [
    { components: ["data_visualization"], states: ["hover"], facts: ["behaviour"] },
  ],
  "chart tooltip motion": [{ components: ["tooltip"], states: ["default"], facts: ["motion"] }],
  "datetime picker": [
    { components: ["datetimepicker"], states: ["empty", "open"], facts: ["styles"] },
    { components: ["datetimepicker"], states: ["selected"], facts: ["behaviour"] },
  ],
  "datepicker calendar": [
    {
      components: ["datepicker"],
      states: ["open", "hover", "focus-visible", "selected"],
      facts: ["styles"],
    },
    {
      components: ["datepicker"],
      states: ["open", "focus-visible", "selected"],
      facts: ["behaviour"],
    },
  ],
  "rich text input": [
    {
      components: ["rich_text_input"],
      states: ["focus-visible", "mixed"],
      facts: ["styles", "behaviour"],
    },
  ],
  "an opened modal's keys": [
    {
      components: ["modal-frame"],
      states: ["open", "focus-visible"],
      facts: ["behaviour"],
    },
  ],
  "modal overlay": [
    { components: ["modal-frame"], states: ["default"], facts: ["styles", "motion"] },
  ],
  "a dialog's edge": [
    { components: ["modal-frame"], states: ["default"], facts: ["styles"], themes: BOTH },
    { components: ["confirm"], states: ["open"], facts: ["styles"], themes: BOTH },
  ],
  "a press on the overlay of a dialog": [
    {
      components: ["confirm", "select-dialog", "chart-table-modal"],
      states: ["open"],
      facts: ["behaviour"],
    },
  ],
  "confirm dialog": [
    { components: ["confirm"], states: ["open"], facts: ["styles", "motion", "behaviour"] },
  ],
  "select list extras in dark mode": [
    { components: SELECTS, states: ["open"], facts: ["styles"], themes: ["dark"] },
    { components: ["option_group"], states: ["open"], facts: ["styles"], themes: ["dark"] },
  ],
  "Builder-measured states in both themes": [
    {
      components: [...TEXT_INPUTS, "datepicker", "timepicker", "feedback_buttons"],
      states: ["default"],
      facts: ["styles"],
      themes: BOTH,
    },
    {
      components: ["overflow", "data_table", "data_visualization"],
      states: ["open"],
      facts: ["styles"],
      themes: BOTH,
    },
    { components: ["datepicker"], states: ["selected"], facts: ["styles"], themes: BOTH },
    {
      components: ["rich_text.rich_text_preformatted", "markdown"],
      states: ["default"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "feedback buttons picked state": [
    { components: ["feedback_buttons"], states: ["selected"], facts: ["styles"], themes: BOTH },
  ],
  "rich text input surfaces": [
    { components: ["rich_text_input"], states: ["default"], facts: ["styles"], themes: BOTH },
  ],
  "text colours in both themes": [
    {
      components: ["rich_text.channel", "channels_select", "multi_static_select"],
      states: ["default", "selected"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "leftover text colours in both themes": [
    {
      components: ["datepicker", "select-dialog", "static_select"],
      states: ["open"],
      facts: ["styles"],
      themes: BOTH,
    },
    { components: ["rich_text.broadcast"], states: ["default"], facts: ["styles"], themes: BOTH },
  ],
  "unknown mentions in both themes": [
    {
      components: ["rich_text.user", "rich_text.usergroup"],
      states: ["default"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "callout colours in both themes": [
    { components: ["callout"], states: ["default"], facts: ["styles"], themes: BOTH },
  ],
  "date and time fields by surface": [
    { components: ["datepicker", "timepicker"], states: ["default"], facts: ["styles"] },
  ],
  "icons that are characters": [
    {
      components: ["email_text_input", "url_text_input", "data_table"],
      states: ["default"],
      facts: ["styles"],
    },
  ],
  "primary and danger button tints": [
    { components: ["button"], states: ["hover", "pressed"], facts: ["styles"], themes: BOTH },
  ],
  "button widths by surface": [{ components: ["button"], states: ["default"], facts: ["styles"] }],
  "tooltip placement": [{ components: ["tooltip"], states: ["hover"], facts: ["styles"] }],
  "rich text input footer divider": [
    { components: ["rich_text_input"], states: ["default"], facts: ["styles"] },
  ],
  "rich text input lists": [
    { components: ["rich_text_input"], states: ["mixed"], facts: ["styles", "behaviour"] },
  ],
  "rich text toolbar in a narrow field": [
    { components: ["rich_text_input"], states: ["default"], facts: ["styles"] },
  ],
  "rich text toolbar drawings": [
    { components: ["rich_text_input"], states: ["default"], facts: ["styles"] },
  ],
  "field placeholders": [
    {
      components: ["static_select", "users_select", "url_text_input", "timepicker", "datepicker"],
      states: ["default"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "theme colours": [
    {
      components: ["static_select", "timepicker", "datepicker"],
      states: ["default", "open"],
      facts: ["styles"],
      themes: BOTH,
    },
    { components: ["button", "icon_button"], states: ["hover"], facts: ["styles"], themes: BOTH },
  ],
  "chart y-axis title": [
    { components: ["data_visualization"], states: ["default"], facts: ["styles"] },
  ],
  "chart fills": [
    { components: ["data_visualization"], states: ["mixed"], facts: ["styles"], themes: BOTH },
  ],
  "image block sizes": [
    { components: ["image", "slack_file"], states: ["default"], facts: ["styles"], themes: BOTH },
  ],
  "narrow messages": [
    {
      components: ["video", "data_visualization", "context"],
      states: ["default"],
      facts: ["styles"],
      widths: ["mobile"],
    },
  ],
  "a pressed button": [{ components: ["button"], states: ["focus-visible"], facts: ["behaviour"] }],
  "carousel width": [{ components: ["carousel"], states: ["default"], facts: ["styles"] }],
  "carousel arrows": [
    {
      components: ["carousel"],
      states: ["default", "focus-visible"],
      facts: ["styles"],
      themes: BOTH,
    },
  ],
  "a modal's actions blocks": [
    {
      components: ["actions", "button", "static_select", "datepicker", "overflow"],
      states: ["default"],
      facts: ["styles"],
      widths: ["desktop"],
    },
  ],
  "container spacing": [
    { components: ["container"], states: ["default"], facts: ["styles"], widths: ["desktop"] },
  ],
  "narrow datetime picker": [
    { components: ["datetimepicker"], states: ["default"], facts: ["styles"], widths: ["mobile"] },
  ],
};

/** The top-level `describe` titles in an interaction test file. */
export function describeTitles(source: string): string[] {
  return [...source.matchAll(/^ {2}describe\("([^"]+)"/gm)].map((m) => m[1]!);
}
