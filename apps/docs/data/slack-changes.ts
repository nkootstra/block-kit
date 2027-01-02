// What changed in Slack's Block Kit: changes in how Slack itself renders or behaves, as Block Kit
// Builder shows them, each linking the pull request where the package followed. The docs render it
// at /slack-changes (components/SlackChanges.astro) and scripts/slack-changes-feed.ts writes its RSS
// feed at /slack-changes/rss.xml after the build. This is not the package's changelog: a fix for
// something the package simply got wrong doesn't belong here.
//
// Adding an entry, when a recapture shows Slack changed something (see "Checking references against
// today's Builder" in tools/visual/README.md):
// 1. Only when the PR says Slack changed: a recapture shows drift, the Builder draws something new,
//    or Slack shipped a new block or element. A difference the package always had is a plain fix.
// 2. Add one entry per change, newest first. A PR that follows several changes gets one entry each.
// 3. `date` is the day the package noticed: the merge date of the first PR in `prs`. Put Slack's
//    own date, when a commit or PR names it, in `note`.
// 4. `area` is the block or element type as Slack names it (`static_select`, `rich_text`), or the
//    surface or part (App Home, modal, tooltips) when the change isn't one element's.
// 5. `description` is one sentence saying what Slack does now, in Slack's terms rather than the
//    package's. `before` and `after` are optional, for a value that changed. Text may use `code`
//    spans for payload keys and values, and no other Markdown.
// 6. `prs` are full pull request URLs in this repository; `id` is `date` plus a short slug, and is
//    the entry's anchor and feed guid, so never change it once published.
// `bun test` in apps/docs (data/slack-changes.test.ts) checks the shape, the order and the links.

export type SlackChangeKind = "new" | "visual" | "behaviour";

export interface SlackChange {
  /** `YYYY-MM-DD-slug`: the entry's anchor on the page and its guid in the feed. */
  id: string;
  /** When the package noticed, `YYYY-MM-DD`: the merge date of the first PR in `prs`. */
  date: string;
  /** The block or element type (`static_select`), or the surface or part it touches. */
  area: string;
  /** A new block or element, a visual change, or a change in behaviour. */
  kind: SlackChangeKind;
  /** A short headline: the feed item's title. */
  title: string;
  /** One sentence: what Slack does now. */
  description: string;
  /** What Slack did before, when a single value changed. */
  before?: string;
  /** What Slack does now, when a single value changed. */
  after?: string;
  /** Anything else worth knowing, such as the date Slack made the change. */
  note?: string;
  /** The pull requests where the package followed, as full URLs. */
  prs: string[];
}

const pr = (number: number) => `https://github.com/nkootstra/block-kit/pull/${number}`;

export const slackChanges: SlackChange[] = [
  {
    id: "2027-01-02-character-count-line-height",
    date: "2027-01-02",
    area: "plain_text_input",
    kind: "visual",
    title: "The character count in a text field sits 1px higher",
    description:
      "The count of characters left in a `plain_text_input` with `max_length` set is on a 16.25px line.",
    before: "18px",
    after: "16.25px",
    note: "Seen in Block Kit Builder on 1 January 2027.",
    prs: [pr(1200)],
  },
  {
    id: "2027-01-02-multiline-field-line-height",
    date: "2027-01-02",
    area: "plain_text_input",
    kind: "visual",
    title: "Lines in a multiline text field stand a little further apart",
    description: "A `plain_text_input` with `multiline` set sets its text on 22.5px lines.",
    before: "22px",
    after: "22.5px",
    note: "Seen in Block Kit Builder on 1 January 2027.",
    prs: [pr(1196)],
  },
  {
    id: "2026-12-30-selection-dialog-escape-closes-list",
    date: "2026-12-30",
    area: "multi-selects",
    kind: "behaviour",
    title: "Escape closes only the open list in a selection dialog",
    description:
      "In a section accessory's selection dialog, Escape closes the open list or a `confirm` question first, and the dialog on the next press.",
    before: "Escape closed the dialog at once",
    after: "Escape closes the list or the question, then the dialog",
    note: "Seen in Block Kit Builder on 29 December 2026.",
    prs: [pr(1192)],
  },
  {
    id: "2026-12-30-selection-dialog-spacing",
    date: "2026-12-30",
    area: "multi-selects",
    kind: "visual",
    title: "The selection dialog is taller, with wider margins",
    description:
      "A section accessory's selection dialog is 224px tall, and its title, field and buttons stand 28px from its sides.",
    before: "208px tall, with 24px at the sides",
    after: "224px tall, with 28px at the sides",
    note: "Block Kit Builder changed on 29 December 2026.",
    prs: [pr(1190)],
  },
  {
    id: "2026-12-30-selection-dialog-question-text",
    date: "2026-12-30",
    area: "multi-selects",
    kind: "visual",
    title: "A selection dialog's confirm question shows its text as written",
    description:
      "The `text` of a `confirm` that a selection dialog asks draws no bold text, links, mentions or emoji, and stands right under the title.",
    before: "`*bold*` was bold and `<https://example.com|the plan>` was a link",
    after: "Both show as they are written, marks and all",
    note: "Block Kit Builder changed on 29 December 2026. Other confirm dialogs still draw links, mentions and emoji.",
    prs: [pr(1190)],
  },
  {
    id: "2026-12-30-confirm-dialog-spacing",
    date: "2026-12-30",
    area: "confirm",
    kind: "visual",
    title: "Confirm dialogs are taller, with wider margins",
    description:
      "A `confirm` dialog's title, text and buttons stand 28px from its sides, its header is 76px and its footer 84px tall, and its text gets at least 50px.",
    before: "167px tall for one line of text, with 24px at the sides",
    after: "210px tall for one line of text, with 28px at the sides",
    note: "Block Kit Builder changed on 29 December 2026.",
    prs: [pr(1191)],
  },
  {
    id: "2026-12-29-selection-dialog-tab-picks-gray-row",
    date: "2026-12-29",
    area: "multi-selects",
    kind: "behaviour",
    title: "Tab picks the grayed row in a selection dialog's list again",
    description:
      "In a section accessory's selection dialog, Tab on the grayed first row picks it, closes the list and stays in the field.",
    before: "Tab closed the list and picked nothing",
    after: "Tab picks the grayed first row",
    note: "Block Kit Builder left the row unpicked on 17 December 2026 and picked it on 28 December 2026.",
    prs: [pr(1174)],
  },
  {
    id: "2026-12-29-multi-select-tab-first-row",
    date: "2026-12-29",
    area: "multi-selects",
    kind: "behaviour",
    title: "Tabbing into a multi-select highlights its first row",
    description:
      "A multi-select's list opened by tabbing into its field in an `input` block starts on its first row, grayed with an Enter key, as after a click, so Enter or another Tab picks that row.",
    before: "No row highlighted until the first arrow key",
    after: "First row grayed, with an Enter key",
    note: "Block Kit Builder highlighted no row on 19 December 2026 and the first one on 28 December 2026.",
    prs: [pr(1173)],
  },
  {
    id: "2026-12-23-media-caret-16px",
    date: "2026-12-23",
    area: "image",
    kind: "visual",
    title: "The caret after an image's or a video's title grows to 16px",
    description:
      "The caret after an image's file size and after a video's title is 16px in the same 24px button, which makes an image's title row 1px taller.",
    before: "A 14px caret on a 24.5px row",
    after: "A 16px caret on a 25.5px row",
    prs: [pr(743)],
  },
  {
    id: "2026-12-23-list-border-continuation",
    date: "2026-12-23",
    area: "rich_text",
    kind: "visual",
    title: "A list with a border and one without no longer continue each other",
    description:
      "A `rich_text_list` without a border after one with `border: 1`, or the reverse, starts a list of its own that counts from its own `offset`, and only the one with a border stands beside the quote bar.",
    before: "One list, numbered on, inside one quote bar",
    after: "Two lists, each with its own numbers",
    prs: [pr(714)],
  },
  {
    id: "2026-12-23-feedback-icons-20px",
    date: "2026-12-23",
    area: "feedback_buttons",
    kind: "visual",
    title: "The icons of feedback buttons and icon buttons grow to 20px",
    description:
      "The thumbs of `feedback_buttons` and the trash can of an `icon_button` are 20px in the same 32px button.",
    before: "18px icons",
    after: "20px icons",
    prs: [pr(745)],
  },
  {
    id: "2026-12-23-plan-first-task",
    date: "2026-12-23",
    area: "plan",
    kind: "visual",
    title: "An expanded plan starts its first task 2px higher",
    description:
      "The first task of an expanded plan starts 4px below the title's row instead of 6px, which makes the plan 2px shorter, and each task's caret sits on the first line of its title: half a pixel higher, and no longer in the middle of a title that wraps.",
    before: "6px above the first task's text",
    after: "4px above the first task's text",
    prs: [pr(712)],
  },
  {
    id: "2026-12-23-data-table-icons-20px",
    date: "2026-12-23",
    area: "data_table",
    kind: "visual",
    title: "A data table's button icons grow to 20px",
    description:
      "The icons of a `data_table`'s Search, expand and More actions buttons, of a cell's expand button and of the previous page's button are 20px in the same buttons, while the next page's caret stays at 18px.",
    before: "16px icons in the toolbar, 18px in a cell and on the previous page's button",
    after: "20px icons",
    prs: [pr(746)],
  },
  {
    id: "2026-12-23-attachment-mention-underline",
    date: "2026-12-23",
    area: "rich_text",
    kind: "visual",
    title: "The link of an attachment mention is underlined",
    description:
      "The link of an `attachment_mention` is underlined like any other link, no longer only while it's hovered.",
    prs: [pr(713)],
  },
  {
    id: "2026-12-23-copy-icon-20px",
    date: "2026-12-23",
    area: "rich_text",
    kind: "visual",
    title: "The icons of a code block's copy button and the link card grow to 20px",
    description:
      "The copy button of a `rich_text_preformatted` and the copy and new tab buttons of the card over a hovered link hold 20px icons in the same 28px button.",
    before: "16px icons",
    after: "20px icons",
    prs: [pr(748)],
  },
  {
    id: "2026-12-19-media-caret-icon-button",
    date: "2026-12-19",
    area: "image",
    kind: "visual",
    title: "The caret after an image's or a video's title is an icon button",
    description:
      "The caret after an image's file size and after a video's title is a 24px gray icon button with 8px corners and a 14px glyph, named `Image preview` or `Video preview`, which makes an image's title row 2px taller.",
    before: "A 15px blue caret on a 22.5px row",
    after: "A 24px gray icon button on a 24.5px row",
    note: "Block Kit Builder showed it on 18 December 2026.",
    prs: [pr(602)],
  },
  {
    id: "2026-12-18-lato-3",
    date: "2026-12-18",
    area: "text",
    kind: "visual",
    title: "Slack draws text in Lato 3",
    description:
      "Block Kit Builder sets text in Lato 3 instead of Lato 2, which draws some lines a fraction of a pixel wider, such as the app name's box growing from 61.86px to 62.06px.",
    before: "Lato 2",
    after: "Lato 3",
    note: "References captured on 14 December 2026 recorded Lato 2, and those captured from 16 December record Lato 3. Every committed reference was recaptured in Lato 3 by 19 December 2026.",
    prs: [
      pr(591),
      pr(597),
      pr(598),
      pr(599),
      pr(600),
      pr(601),
      pr(602),
      pr(605),
      pr(608),
      pr(609),
      pr(610),
      pr(613),
    ],
  },
  {
    id: "2026-12-17-selection-dialog-hover-row",
    date: "2026-12-17",
    area: "multi-selects",
    kind: "behaviour",
    title: "A hovered row in a selection dialog's list turns blue",
    description:
      "In a section accessory's selection dialog, the row under the pointer becomes the active, blue one, and a grayed first row loses its gray and its Enter key.",
    before: "Hovering left the grayed first row as it was",
    after: "The hovered row is highlighted",
    note: "Block Kit Builder's recaptured `@open-hover-option-1` shows the hovered first row blue, with no Enter key, on 17 December 2026.",
    prs: [pr(584)],
  },
  {
    id: "2026-12-17-carousel-one-card",
    date: "2026-12-17",
    area: "carousel",
    kind: "visual",
    title: "A carousel shows one card at a time",
    description:
      "A carousel shows one card at a time, with a Previous slide and a Next slide button either side of it; it no longer scrolls or swipes sideways, and the buttons grey out at the first and last card.",
    before: "A row of cards scrolling sideways, arrows over its edges",
    after: "One card, with the buttons outside it",
    prs: [pr(572)],
  },
  {
    id: "2026-12-17-select-option-line-height",
    date: "2026-12-17",
    area: "multi-selects",
    kind: "visual",
    title: "Taller lines in a selection dialog's option rows",
    description:
      "Slack sets the option rows of a section accessory's selection dialog on 22.5px lines, so their text sits 0.75px higher in its 28px row.",
    before: "22.0002px",
    after: "22.5px",
    note: "Block Kit Builder drew the recaptured list on 16 December 2026.",
    prs: [pr(574)],
  },
  {
    id: "2026-12-17-selection-dialog-tab-grey-row",
    date: "2026-12-17",
    area: "multi-selects",
    kind: "behaviour",
    title: "Tab no longer picks the greyed row in a selection dialog's list",
    description:
      "In a section accessory's selection dialog, Tab on the greyed first row closes the list without picking it.",
    before: "Tab picked the greyed first row",
    after: "Tab closes the list and picks nothing",
    note: "Block Kit Builder's recaptured `@dialog-focus-tab-3` shows the placeholder after that Tab, on 16 December 2026. Later that month Tab picked the row again.",
    prs: [pr(575)],
  },
  {
    id: "2026-12-13-multi-select-click-no-row",
    date: "2026-12-13",
    area: "multi-selects",
    kind: "behaviour",
    title: "A clicked multi-select opens with no row highlighted again",
    description:
      "A multi-select's list opened by a click or by tabbing into it highlights no row and shows no Enter key, so Enter picks nothing until an arrow key highlights a row.",
    before: "First row greyed, with an Enter key",
    after: "No row highlighted until the first arrow key",
    note: "Slack never undid the 2 December 2026 change for a person's click: our recordings of 13 and 14 December 2026 released the mouse button at once. Recorded again on 24 December 2026 with a click as long as a person's, a clicked list starts on its first row, grayed with an Enter key. Tabbing into the field highlighted no row until later that month.",
    prs: [pr(527), pr(804)],
  },
  {
    id: "2026-12-13-confirm-line-height",
    date: "2026-12-13",
    area: "confirm",
    kind: "visual",
    title: "Taller lines in confirmation dialogs",
    description:
      "Slack sets a `confirm` dialog's text on 22.5px lines, so the dialog grows by half a pixel per line.",
    before: "22px",
    after: "22.5px",
    note: "Block Kit Builder showed 22px on 6 December 2026 and 22.5px on 13 December 2026.",
    prs: [pr(524)],
  },
  {
    id: "2026-12-13-label-line-height",
    date: "2026-12-13",
    area: "input, checkboxes, radio_buttons",
    kind: "visual",
    title: "Taller lines in input labels, hints and checkbox and radio options",
    description:
      "Slack sets an `input` block's label and hint and each `checkboxes` and `radio_buttons` option on 22.5px lines, so forms grow by half a pixel per line.",
    before: "22px",
    after: "22.5px",
    note: "Block Kit Builder showed 22px on 6 December 2026 and 22.5px on 13 December 2026.",
    prs: [pr(524)],
  },
  {
    id: "2026-12-13-agent-pill-name",
    date: "2026-12-13",
    area: "plan, task_card",
    kind: "behaviour",
    title: "Plan and task card pills named by their title",
    description:
      'Slack names a `plan` or `task_card` pill by its title alone, and sets the block in a group named "Plan" or "Task".',
    before: "Tasks performed: <title>",
    after: "<title>",
    note: 'Block Kit Builder used the "Tasks performed:" name on 6 December 2026 and the title on 13 December 2026.',
    prs: [pr(523)],
  },
  {
    id: "2026-12-13-agent-sparkle",
    date: "2026-12-13",
    area: "plan, task_card",
    kind: "visual",
    title: "A sparkle and a shimmer for running agent tasks",
    description:
      "While a `plan` or `task_card` is `pending` or `in_progress`, Slack shows a sparkle whose colour pulses where the spinner was, sweeps a shimmer across the toggle's title, and marks a finished one with an outline check instead of a filled one.",
    note: "Block Kit Builder showed the spinner on 6 December 2026 and the sparkle on 13 December 2026. The plan's timeline marks its running step with the same sparkle.",
    prs: [pr(522)],
  },
  {
    id: "2026-12-13-agent-pill-focus-corners",
    date: "2026-12-13",
    area: "plan, task_card",
    kind: "visual",
    title: "Rounder focus ring on plan and task card pills",
    description:
      "A `plan` or `task_card` pill with keyboard focus keeps its 12px corners instead of tightening them to 8px.",
    before: "8px",
    after: "12px",
    note: "Block Kit Builder showed 8px on 6 December 2026 and 12px on 13 December 2026.",
    prs: [pr(522)],
  },
  {
    id: "2026-12-13-button-focus-corners",
    date: "2026-12-13",
    area: "button, overflow, multi-selects",
    kind: "visual",
    title: "Focused buttons keep their corners",
    description:
      "A `button`, an `overflow` menu button or a section accessory's multi-select button with keyboard focus keeps its 4px corners instead of rounding them to 8px.",
    before: "8px",
    after: "4px",
    note: "Block Kit Builder showed 8px on 6 December 2026 and 4px on 13 December 2026. A file input's button and a confirm dialog's Cancel button still round to 8px.",
    prs: [pr(525), pr(529)],
  },
  {
    id: "2026-12-13-message-header-spacing",
    date: "2026-12-13",
    area: "message",
    kind: "visual",
    title: "Tighter spacing in the message header",
    description:
      "Slack leaves 4px after the app name, the APP badge and the timestamp above a message, so the timestamp sits 1px closer to the name.",
    before: "5px",
    after: "4px",
    note: "Block Kit Builder showed 5px on 6 December 2026 and 4px on 13 December 2026.",
    prs: [pr(518)],
  },
  {
    id: "2026-12-06-dark-app-name-and-modal-title",
    date: "2026-12-06",
    area: "message, modal",
    kind: "visual",
    title: "Lighter app name and modal title in the dark theme",
    description:
      "In the dark theme, Slack draws the app name above a message and a modal's title lighter than the message text.",
    before: "#d1d2d3, the message text colour",
    after: "#f8f8f8",
    note: "The light theme is unchanged.",
    prs: [pr(488)],
  },
  {
    id: "2026-12-06-select-hint-colour",
    date: "2026-12-06",
    area: "select menus",
    kind: "visual",
    title: "Select hints in the secondary text colour",
    description:
      'A list\'s "Type a minimum of N characters…" and "Nothing could be found." rows, and a multi-select\'s "You can select up to N items.", use Slack\'s secondary content text colour.',
    after: "#454447, #b9babd in the dark theme",
    prs: [pr(488)],
  },
  {
    id: "2026-12-06-contact-card-notice",
    date: "2026-12-06",
    area: "contact_card",
    kind: "visual",
    title: "Contact card notice in the tertiary text colour",
    description:
      "A contact card's \"This content could not be displayed.\" notice uses Slack's tertiary text colour instead of half-opacity text.",
    after: "#5e5d60, #9a9b9e in the dark theme",
    prs: [pr(488)],
  },
  {
    id: "2026-12-06-multi-select-dialog-first-row",
    date: "2026-12-06",
    area: "multi-select dialog",
    kind: "behaviour",
    title: "The selection dialog opens on a greyed first row",
    description:
      "When a click opens the list in a section accessory's multi-select dialog, Slack starts on the first row, greyed with an Enter key at its end, as Tab does.",
    prs: [pr(488)],
  },
  {
    id: "2026-12-02-multi-select-click-first-row",
    date: "2026-12-02",
    area: "multi-selects",
    kind: "behaviour",
    title: "A clicked multi-select opens on its first row",
    description:
      "A multi-select's list opened by a click starts on its first row, greyed with an Enter key, as when the keyboard opens it.",
    before: "No row highlighted until the first arrow key",
    after: "First row greyed, with an Enter key",
    prs: [pr(476)],
  },
  {
    id: "2026-12-02-composer-colours",
    date: "2026-12-02",
    area: "rich_text_input",
    kind: "visual",
    title: "New rich text input border and dark background",
    description:
      "The rich text input has a new light-theme border colour and a new dark-theme background, formatting bar included.",
    before: "Border rgba(29, 28, 29, 0.13), dark background #222529",
    after: "Border rgba(94, 93, 96, 0.13), dark background #212428",
    prs: [pr(475)],
  },
  {
    id: "2026-12-02-media-svg-icons",
    date: "2026-12-02",
    area: "image, video",
    kind: "visual",
    title: "Image and video carets and the play button are SVG icons",
    description:
      "The caret after an image's file size and after a video's title, and the video's play button, are inline SVG icons instead of icon-font glyphs, which makes the caret's button shorter.",
    before: "Caret button 17.2px tall",
    after: "Caret button 15.4px tall",
    prs: [pr(474)],
  },
  {
    id: "2026-12-02-pill-corners",
    date: "2026-12-02",
    area: "rich_text",
    kind: "visual",
    title: "Smaller corners on mention, colour and entity pills",
    description:
      "The @here and @channel mention, a private channel mention, the colour swatch, the entity slugs, the Salesforce data field and the citation chip have 2px corners.",
    before: "3px",
    after: "2px",
    note: "User mentions and code spans keep 3px.",
    prs: [pr(473)],
  },
  {
    id: "2026-11-17-tooltip-line-height",
    date: "2026-11-17",
    area: "tooltips",
    kind: "visual",
    title: "Shorter tooltips",
    description:
      "Tooltips set their 13px bold text on a 16.25px line, so a one-line tooltip is 32px tall.",
    before: "18px line, 34px tall",
    after: "16.25px line, 32px tall",
    prs: [pr(406)],
  },
  {
    id: "2026-11-17-video-byline",
    date: "2026-11-17",
    area: "video",
    kind: "visual",
    title: "New video byline colours",
    description:
      "A video's author and the separator after it use Slack's tertiary text colour, and the provider name is lighter in the dark theme.",
    after: "Author #5e5d60 (#9a9b9e dark), provider #f8f8f8 in dark",
    prs: [pr(406)],
  },
  {
    id: "2026-11-16-grouped-list-highlight",
    date: "2026-11-16",
    area: "static_select",
    kind: "behaviour",
    title: "Grouped lists open on the chosen option",
    description:
      "A select with `option_groups` that a click opens highlights the chosen option, or the first one, as an ungrouped list does.",
    before: "Nothing highlighted until a key or the pointer moved",
    prs: [pr(403)],
  },
  {
    id: "2026-11-16-datepicker-width",
    date: "2026-11-16",
    area: "datepicker",
    kind: "visual",
    title: "A narrower calendar",
    description: "The datepicker's calendar popup is one pixel narrower.",
    before: "349px",
    after: "348px",
    prs: [pr(403)],
  },
  {
    id: "2026-11-16-preformatted-copy-space",
    date: "2026-11-16",
    area: "rich_text",
    kind: "visual",
    title: "Room for the code block's copy button",
    description: "A preformatted block keeps 32px free on its right for its copy control.",
    before: "8px",
    after: "32px",
    prs: [pr(403)],
  },
  {
    id: "2026-11-16-dark-accent",
    date: "2026-11-16",
    area: "select menus, datepicker",
    kind: "visual",
    title: "A brighter dark-theme accent",
    description:
      "In the dark theme, a list's chosen row and the calendar's today use a brighter blue.",
    before: "#1d9bd1",
    after: "#2ba5ce",
    prs: [pr(403)],
  },
  {
    id: "2026-11-15-line-height",
    date: "2026-11-15",
    area: "message",
    kind: "visual",
    title: "Message text moves to a 22.5px line",
    description:
      "Body text uses a 1.5 line height, so 15px text sits on a 22.5px line, and 13px context, table, image-title and card-subtext text uses a 1.25 line height, a 16.25px line.",
    before: "15px text on a 22px line",
    after: "15px text on a 22.5px line",
    note: "Slack made the change around 14 November 2026. Labels, checkbox and radio options, multi-line inputs and the video block keep their 22px line, and so does the confirm dialog (#410). Later PRs follow it in the Salesforce data field and the expanded plan.",
    prs: [pr(402), pr(410), pr(413), pr(417)],
  },
  {
    id: "2026-11-15-message-header",
    date: "2026-11-15",
    area: "message",
    kind: "visual",
    title: "A compact message header",
    description:
      "The message header is a compact 16.5px row with a 15px line, level with the top of the avatar.",
    prs: [pr(402)],
  },
  {
    id: "2026-11-15-card-buttons",
    date: "2026-11-15",
    area: "card",
    kind: "visual",
    title: "Card buttons split around danger",
    description:
      "With three buttons, a card puts the danger ones on the left and the rest on the right; with one or two, they all sit together on the right.",
    note: "The order is still danger, default, primary.",
    prs: [pr(402)],
  },
  {
    id: "2026-11-15-rich-text-input",
    date: "2026-11-15",
    area: "rich_text_input",
    kind: "visual",
    title: "A taller rich text input with quieter buttons",
    description:
      "The formatting buttons take the footer's colour, the first one loses its left margin, and the editor grows to a taller default height cap.",
    after: "196px height cap",
    prs: [pr(402)],
  },
  {
    id: "2026-11-15-multi-select-tokens",
    date: "2026-11-15",
    area: "multi-selects",
    kind: "visual",
    title: "Taller text tokens in multi-selects",
    description:
      "A multi-select's tokens with a text label are 29.5px tall, while user and channel tokens stay 28px.",
    before: "28px",
    after: "29.5px",
    prs: [pr(402)],
  },
  {
    id: "2026-11-15-app-home",
    date: "2026-11-15",
    area: "App Home",
    kind: "visual",
    title: "App Home drops its inset and shrinks its title",
    description:
      "The Home tab's blocks lose the inset Slack gave them in October, and its title is 15px with a 15px icon.",
    before: "16px title and icon",
    after: "15px title and icon",
    prs: [pr(402), pr(403)],
  },
  {
    id: "2026-10-25-container-bottom-margin",
    date: "2026-10-25",
    area: "container",
    kind: "visual",
    title: "8px below a container",
    description: "A container block keeps 8px of margin below it.",
    before: "No margin below",
    after: "8px",
    note: "Every container Block Kit Builder drew from 7 October 2026 on has it.",
    prs: [pr(337), pr(338)],
  },
  {
    id: "2026-10-16-static-select-field-again",
    date: "2026-10-16",
    area: "static_select",
    kind: "behaviour",
    title: "The static select is typed into again",
    description:
      "A single `static_select` is a field you type into again, a week after Slack made it a button.",
    note: "Block Kit Builder drew the button from 9 to 15 October 2026.",
    prs: [pr(229)],
  },
  {
    id: "2026-10-15-app-home-inset",
    date: "2026-10-15",
    area: "App Home",
    kind: "visual",
    title: "App Home insets its blocks",
    description:
      "The Home tab's blocks sit 8px further in, with 12px of padding on three sides and 36px on the right.",
    note: "Slack removed the inset again in November.",
    prs: [pr(232)],
  },
  {
    id: "2026-10-09-static-select-button",
    date: "2026-10-09",
    area: "static_select",
    kind: "behaviour",
    title: "The static select becomes a button",
    description:
      "A single `static_select` is a button showing the chosen option, or the placeholder between dashes (`--Select an item--`), and its list can't be typed into.",
    note: "Slack went back to the typed-into field a week later.",
    prs: [pr(187)],
  },
  {
    id: "2026-10-06-card-icon-contain",
    date: "2026-10-06",
    area: "card",
    kind: "visual",
    title: "Card icons are letterboxed, not cropped",
    description:
      "A card shows a non-square icon whole in its 36px slot instead of cropping it; the hero image still fills its box.",
    before: "`object-fit: cover`",
    after: "`object-fit: contain`",
    prs: [pr(83), pr(85)],
  },
  {
    id: "2026-10-06-bordered-list-quote-group",
    date: "2026-10-06",
    area: "rich_text",
    kind: "visual",
    title: "A bordered list joins the quote after it",
    description:
      "A `rich_text_list` with `border: 1` sits in one quote group with the `rich_text_quote` elements right after it, under a single bar with 4px above and below.",
    prs: [pr(83), pr(86)],
  },
];
