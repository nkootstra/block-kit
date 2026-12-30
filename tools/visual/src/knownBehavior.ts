/**
 * Where a replay on our rendering differs from Slack's behaviour recording and we know why.
 * `probes.ts --check` fails on any other difference, and on an entry that no longer matches one.
 */
export interface KnownDifference {
  reason: string;
  /** The recordings it's in, by name; every recording without it. */
  in?: RegExp;
  /** The differences, as diffObservations words them. */
  line: RegExp;
  /** The pull request that removes the difference. Until it merges, the entry may match or not. */
  until?: string;
}

const PEOPLE =
  /(users|conversations|channels)[-_]select|optional-inputs|multi-selects@pick|all-selects@tab-down|multi-select-kinds@(click|enter)-/;

export const KNOWN_DIFFERENCES: KnownDifference[] = [
  {
    reason:
      "Slack replaces the button below a cut text by another one when it's pressed, so the focus is lost. Ours stays, for a keyboard and a screen reader, as Slack's own does below cut blocks.",
    in: /message-attachments\/lines-8@show-more|task-card\/long-details@open-all/,
    line: /focus\.(where|target|role): Slack missing, ours ("preview"|null|"button")$/,
  },
  {
    reason:
      "Slack leaves nothing focused after Yes; ours goes back to the field, for a keyboard and a screen reader.",
    in: /(select|input)-confirm@pick-yes/,
    line: /after step [4-6] .*: focus\.(where|target|role): Slack missing, ours ("preview"|"field-1"|"combobox")$/,
  },
  {
    reason:
      "Slack's time field already shows the new time while its dialog asks; ours shows it after Yes, as both do for a date.",
    in: /clear-confirm@time-yes/,
    line: /after step [45] .*: field-3\.value: Slack "12:00 AM", ours "11:00 AM"$/,
  },
  {
    reason:
      'Slack makes a plan\'s task with nothing to reveal a disabled button that is marked as expanded. A screen reader would meet every such task twice, the second time as "expanded" where nothing opened: its list item already has its name and status. In Slack only the first task and its button are in the Tab order; in ours every task is, so each button would add a stop. Ours is a plain header.',
    in: /plan\/mixed@tasks/,
    line: /: task-\d+\.(expanded|disabled): Slack "true", ours missing$/,
  },
  {
    reason:
      'The "x" on a chip in Slack\'s selection dialog only answers the pointer; ours is a button the keyboard reaches.',
    in: /multi_static_select\/accessory@dialog-chip-tab/,
    line: /after step [78] .*: focus\.(name: Slack "Close", ours "Remove Option 1"|target: Slack null, ours "remove-1")$/,
  },
  {
    reason:
      "Tabbing back into the field of Slack's selection dialog selects all of it, so one Backspace removes every pick. Ours marks the last one, as on the first visit: nobody loses all their picks to one key.",
    in: /multi_static_select\/accessory@dialog-mark-leave/,
    line: /after step (2[3-9]|30) .*: (field-1\.value|focus\.name): Slack "Select items", ours "[12] selected"$/,
  },
  {
    reason:
      "With the list of its selection dialog open, Slack's Escape closed only the list on 29 December 2026, and the dialog too on 25 December, as ours does.",
    in: /multi_static_select\/accessory@dialog-mark-type/,
    line: /after step 2[123] .*: (focus\.\w+: Slack ("layer"|null|"combobox"|"Select items"), ours "(preview|field-1|button|1 selected)"|layers: Slack \["dialog dialog"\], ours \[\])$/,
  },
  // How the two sides are observed.
  {
    reason: "Slack's side reads a space between two chips; the chips are drawn alike.",
    in: /clear-confirm|multi_static_select\/modal-input@(mark-pick|backspaces)|second-picked@leave/,
    line: /field-1\.value: Slack "(Planning In review( Released)?|Option 1 Option 2|Bravo Alpha)", ours "(PlanningIn review(Released)?|Option 1Option 2|BravoAlpha)"$/,
  },
  {
    reason:
      "Slack's side reports no open or closed state for this control, so there's nothing to compare.",
    line: /\.expanded: Slack missing, ours "(true|false)"$/,
  },
  {
    reason:
      "A scroller reports the state of its first control that has one: in Slack, the open list.",
    in: /optional-inputs@submit/,
    line: /scroller-1\.expanded: Slack "true", ours "false"$/,
  },
  {
    reason: "Slack's data table counts as loading throughout, though it's drawn and answers.",
    in: /data-table/,
    line: /busy: Slack true, ours false$/,
  },
  {
    reason: "Slack only keeps the rows near the visible ones in the page.",
    in: /timepicker|static-select\/many-items|(clear|more|datetime)-confirm@time|multi-select-kinds/,
    line: /option-\d+\.selected: Slack missing, ours "false"$/,
  },
  {
    reason: "The same, so once Slack's long list scrolls, its first rows are others than ours.",
    in: /static-select\/many-items@(scroll-field-1|wheel|list-end)/,
    line: /option-1\.selected: Slack "false", ours "true"$/,
  },
  {
    reason:
      "The same, so the chosen time has a lower row number in Slack's scrolled list than in ours, or none.",
    in: /contexts\/datetimepicker|timepicker-on-the-hour|(clear|more|datetime)-confirm@time/,
    line: /option-\d+\.selected: Slack ("true", ours "false"|"false", ours "true"|missing, ours "true")$/,
  },
  {
    reason:
      "The same: in a modal's and App Home's lower list the picked Color 15 is Slack's tenth row, and none once the list is back at its top.",
    in: /(modal|home)\/multi-select-kinds@click-far/,
    line: /option-1[05]\.selected: Slack ("true", ours "false"|"false", ours "true"|missing, ours "true")$/,
  },
  {
    reason:
      "The replay scrolls that row into view before it clicks, 12px further in ours, whose list keeps its padding in view. Neither list moves after the pick.",
    in: /(modal|home)\/multi-select-kinds@click-far/,
    line: /layers\.0\.scrollTop: Slack 168, ours 180$/,
  },
  {
    reason: "The same, and Slack counts a group's heading as an option.",
    in: /option-group\/many-items/,
    line: /option-\d+\.selected: Slack ("false", ours missing|missing, ours "false")$/,
  },
  {
    reason:
      "The same: the chosen Option 18 is Slack's ninth row once the list is scrolled down, and none at its top.",
    in: /multi-static-select\/far-picked@(clicked|leave)/,
    line: /option-\d+\.selected: Slack (missing, ours "(true|false)"|"true", ours "false")$/,
  },
  {
    reason:
      "A wheel as long as the list brings a row under the mouse that Slack hadn't drawn yet, and it isn't highlighted; after a shorter one the row under the mouse is, as ours always is (many-items@wheel).",
    in: /multi-static-select\/far-picked@leave/,
    line: /after step [45] .*: activeOption: Slack null, ours "Option 14"$/,
  },
  {
    reason: "A tooltip or card left over from the capture before this one.",
    in: /scroll-menu-1|poke-emoji-1|file_input|user-mention\/default|list\/many-items|context\/many-items|citation|message-mention|disabled-inputs@save/,
    line: /(before the first step|after step \d+ .*): (tooltip: Slack "[^"]+", ours null|layers: Slack \["popover"\], ours \[\])$/,
  },
  {
    reason:
      "An earlier capture left Slack's list open, so the first click closed it and Enter opens nothing.",
    in: /multi-static-select\/many-items@scroll-field-1/,
    line: /(before the first step|after step 1 \(click field-1\)|after step 2 \(key Enter\)): (layers|field-1\.expanded|option-\d+\.selected): /,
  },
  {
    reason:
      "The same Tab, which Slack keeps on the picked row in a message until Escape; ours moves on to the next select.",
    in: /input\/multi-select-kinds@(tab|click-tab)/,
    line: /after step ([6-9]|1[01]) .*: (focus\.(target|name)|field-[12]\.expanded|option-\d+\.selected): /,
  },
  {
    reason:
      "The same Tab again: Slack's list also stays open in a modal's or App Home's block with dispatch_action. The Builder's block options button comes after the field there.",
    in: /(modal|home)\/multi-select-dispatch@tab/,
    line: /after step ([5-9]|10) .*: (focus\.\w+|tooltip|layers|field-1\.expanded|option-\d+\.selected): /,
  },
  {
    reason:
      "Slack's Tab goes to the Builder's block options button before the next select, whose list therefore opens a Tab later.",
    in: /(modal|home)\/multi-select-kinds@(tab|click-tab)/,
    line: /after step ([4-9]|1[01]) .*: (focus\.\w+|tooltip|layers|field-2\.expanded|option-\d+\.selected): /,
  },
  {
    reason:
      "A click beside Slack's open list only closes it: a layer over the page takes the click, and the link under it isn't focused.",
    in: /multi-select-kinds@click-elsewhere/,
    line: /after step [45] .*: (focus\.\w+: Slack ("field-1"|"combobox"|"Colors"), ours |layers: Slack \["popover"\], ours \[\]$)/,
  },
  {
    reason: "Slack's field has a space between its chips as text, and ours a margin.",
    in: /multi-select-kinds@(tab|click-tab)/,
    line: /field-1\.value: Slack "Color 2 Color 1", ours "Color 2Color 1"$/,
  },
  {
    reason:
      "In a message, Tab stays on the gray row Slack has just picked, so it never reaches the third select; Escape lets it go. Ours moves on on purpose, or the keyboard would be trapped. Its Tabs are also one ahead, as the Builder has a block options button before each select.",
    in: /empty-multi-selects@tab-through/,
    line: /after step ([4-9]|1[0-3]) .*: (focus\.\w+|layers|tooltip|field-\d\.expanded|option-\d\.selected): /,
  },
  {
    reason:
      "The Builder puts its own block options buttons in the Tab order (builder-modal-block-options).",
    in: /accessory@enter-button-1|many-items@tab-link-1|modal\/form@tab|disabled-inputs@press/,
    line: /\(key (Shift\+)?Tab\): (focus\.\w+|tooltip): /,
  },
  {
    reason: "Tab goes on to the Builder's block options button, which shows its tooltip.",
    in: /no-search@(arrows-tab|ends|tab-chosen)/,
    line: /\((key Tab|wait 300)\): (focus\.\w+: Slack ("preview"|"button"|null), ours missing|tooltip: Slack "Click for options", ours null)$/,
  },
  {
    reason: "The same button, whose tooltip counts as a layer (builder-modal-block-options).",
    in: /multi_static_select\/modal-input@typed-escape-tab/,
    line: /\(key Tab\): (focus\.\w+|tooltip|layers): /,
  },
  {
    reason:
      "What's typed after a chip is in Slack's field as text and in ours in an input, which the field's text leaves out.",
    in: /(clear-confirm@mark-typed|multi_static_select\/modal-input@pick-type)/,
    line: /: field-1\.value: Slack "(Planning In review d", ours "PlanningIn review|Option 1 o", ours "Option 1)"$/,
  },
  {
    reason:
      "The same: the wait after that Tab, with the focus still on another control than Slack's. Stays as long as the Builder has that button.",
    in: /disabled-inputs@press/,
    line: /after step (7|9) \(wait 300\): (focus\.\w+|tooltip): /,
  },
  {
    reason:
      "A click on a disabled button focuses the Builder's region around the block; ours has no such region.",
    in: /actions\/disabled@(keys|why)/,
    line: /\((click button-1|wait 300)\): focus\.\w+: Slack ("preview"|null), ours missing$/,
  },
  {
    reason:
      "The same click: Tab goes on from that region to the button in Slack, and from the button to the next one in ours. Stays, as a probe can't reach the buttons without a click: a first Tab goes to the Builder's own.",
    in: /actions\/disabled@keys/,
    line: /after step ([2-9]|1[0-4]) .*: (focus\.\w+|tooltip): /,
  },
  {
    reason:
      "Slack empties a disabled select's input under the chosen text; ours keeps it readable.",
    in: /disabled-inputs/,
    line: /field-1\.value: Slack "", ours "Planning"$/,
  },
  {
    reason: "The same for a select in a modal once its choice is confirmed.",
    in: /input-confirm@pick-yes/,
    line: /after step [56] .*: field-1\.value: Slack "", ours "In review"$/,
  },
  {
    reason:
      "Slack's disabled rich text input isn't editable but doesn't say it's disabled; ours does.",
    in: /disabled-inputs/,
    line: /richtext-1\.disabled: Slack missing, ours "true"$/,
  },
  {
    reason: "The sender's name is the Builder's: a click focuses the region around its preview.",
    in: /@poke-sender-1/,
    line: /focus\.\w+: Slack ("page"|null|"region"), ours missing$/,
  },
  {
    reason:
      "Tab leaves the message: the Builder's page goes on with its JSON editor, and ours has nothing after it.",
    in: /message-attachments\/blocks-8@focus/,
    line: /\(key Tab\): focus\.\w+: Slack ("page"|null|"textbox"), ours missing$/,
  },
  {
    reason: "The Builder doesn't honor focus_on_load (builder-modal-focus-on-load).",
    in: /dispatch-rich-text@type/,
    line: /focus\.\w+: Slack missing, ours /,
  },
  {
    reason:
      "The Builder's screen has two pixels to a CSS pixel, so its table's end is at 1723.5, " +
      "recorded as 1724; the replay has one, and ends at 1723.",
    in: /table\/long-content@scroll-scroller-1/,
    line: /scroller-1\.scrollLeft: Slack 1724, ours 1723$/,
  },
  {
    reason: "Our modal body scrolls once the errors show; the Builder's preview grows.",
    in: /required-multi-selects/,
    line: /scroller-1\.\w+: Slack missing, ours \d+$/,
  },
  {
    reason: "Slack's label and its (optional) have no space between them in the text.",
    in: /optional-inputs@submit|modal\/form@tab/,
    line: /focus\.name: Slack "\w+\(optional\)", ours "\w+ \(optional\)"$/,
  },
  {
    reason: "Our open sort menu is named after its Sort heading; Slack's has no name of its own.",
    in: /data-table/,
    line: /focus\.name: Slack "AscendingDescending(?:Clear Sort)?", ours "Sort"$/,
  },
  {
    reason: "Our carousel's arrows count as icon buttons, too.",
    in: /carousel/,
    line: /(icon-1\.disabled: Slack missing|focus\.target: Slack "arrow-2"), ours /,
  },
  {
    reason: "Slack's container header counts as a pill, too.",
    in: /collapsible@poke-collapse-1/,
    line: /(pill-1\.expanded|focus\.target): Slack /,
  },
  {
    reason: "The recording took the emoji's image in Slack's tooltip for a member's picture.",
    in: /@poke-emoji-1/,
    line: /tooltip: Slack "<member>", ours ":basketball:"$/,
  },
  {
    reason: "The Builder's workspace has more members and channels than our test directory.",
    in: PEOPLE,
    line: /option-\d+\.selected: Slack "false", ours missing$/,
  },
  {
    reason:
      'Our test directory has nobody named "slackbot", so there is nothing to highlight or pick.',
    // The recordings that type it.
    in: /(users|conversations)[-_]select\/.*@(pick|submit|dialog-|typed-user)|conversations-select@dialog-find-user|@pick-confirm-(users|conversations)|optional-inputs@submit|multi-select-kinds@(click|enter)-(person|conversation)/,
    line: /activeOption: Slack "<member>", ours null$|option-1\.(disabled: Slack missing, ours "true"|selected: Slack missing, ours "false")$|(\(key Enter\)|\(click submit-1\)): (layers: |field-\d\.(expanded|value): ).*|(field-1\.value|focus\.\w+|field-\d\.value): Slack ("1 selected"|null|"combobox"|"Select users"), ours /,
  },
  {
    reason:
      "The same: with nobody picked, ours keeps its list open on what was typed after the pick's wait too. The channel picks compare, and so do the option picks beside them.",
    in: /multi-select-kinds@(click|enter)-(person|conversation)/,
    line: /(option-\d+\.selected: Slack "true", ours missing|\(wait 300\): (layers: Slack \[\], ours \["popover listbox"\]|field-\d\.(expanded: Slack "false", ours "true"|value: .*)))$/,
  },
  {
    reason: "Slack's field holds no text while its choice shows over it (typed-select-keyboard).",
    in: /select|modal\/form@/,
    line: /field-\d\.value: Slack ("undefined"|""), ours "[^"]+"$/,
  },
  {
    reason:
      "The same, so the third row this probe clicks is 4:00 AM in Slack's scrolled list and 1:00 AM in ours.",
    in: /more-confirm@time-pick/,
    line: /field-2\.value: Slack "4:00 AM", ours "1:00 AM"$/,
  },
  // What differs for a reader. Each waits for a decision, a capture or a fix.
  {
    reason:
      "A pressed button is disabled for a second. The replay steps faster than the capture did, so ours can still be in that second when Slack's is past it.",
    in: /@(press-twice|tab-button-1|enter-button-[12]|space-button-2)$/,
    line: /^after step 2 .*: button-1\.disabled: Slack missing, ours "true"$/,
  },
  {
    reason:
      "A pressed button is disabled for a second. One that opens a confirm dialog sends nothing, so the capture waited longer than that second for a payload before it read Slack; the replay reads ours within it.",
    in: /@(confirm-(escape|focus-tab-[12]|hover-confirm-1|press-(confirm|deny)-1)|poke-confirm-1|asks)$/,
    line: /^after step [12] .*: button-[12]\.disabled: Slack missing, ours "true"$/,
  },
  {
    reason:
      "A press on the disabled button focuses the Builder's draggable wrapper; ours has none, and the button keeps the focus.",
    in: /@press-twice/,
    line: /focus\.(target|role|name): Slack (null|"A section with an accessoryClick me"), ours /,
  },
  {
    reason: "Slack focuses a clicked card, emoji or video overlay that has no role or name.",
    in: /@poke-(card|emoji|video)-1/,
    line: /focus\.\w+: Slack ("preview"|null|""), ours /,
  },
  {
    reason: "Our chart menu shows Copy as image disabled.",
    in: /area-multi-series|chart-table-modal/,
    line: /menuitem-3\.disabled: Slack missing, ours "true"$/,
  },
  {
    reason: "Tab stops at the region around our full table, at the table itself in Slack.",
    in: /@table-focus-tab-2|@full-table/,
    line: /focus\.(role|name): Slack ("table"|"(Series|Row) ).*, ours ("region"|"Twelve series"|"Table")$/,
  },
  {
    reason:
      "The kind `action` is a message's hover toolbar in ours, and a table's buttons too in Slack.",
    in: /table\/rows-30@table-focus/,
    line: /focus\.target: Slack "action-1", ours null$/,
  },
  {
    reason: "Our More actions button shows its tooltip when the closed table gives the focus back.",
    in: /@table-hover-close-1/,
    line: /tooltip: Slack null, ours "More actions"$/,
  },
  {
    reason:
      "ArrowDown moves into our calendar, a documented shortcut of ours; Enter then picks (datepicker-calendar-keyboard).",
    in: /contexts\/datepicker\/actions@keyboard/,
    line: /(\(key ArrowDown\): focus\.\w+|\(key Enter\): layers): /,
  },
  {
    reason:
      "Slack's file input opens its Add file dialog; ours opens the system's file picker (file-input-slack-dialog).",
    in: /file_input\/modal-input@poke-file-1/,
    line: /(focus\.\w+|layers|tooltip): Slack /,
  },
  {
    reason:
      "The recording has no kind for the deny button of the question in a multi-select's selection dialog; its role and name are the same as ours.",
    in: /multi-confirm(-long|-marks|-ampersands)?@(side-(asks|no|yes)|marks-ask|plain-asks)/,
    line: /after step \d+ .*: focus\.target: Slack null, ours "deny-2"$/,
  },
  {
    reason:
      "While a multi-select's selection dialog asks its question, Slack's dialog has the role presentation; ours stays the dialog that holds the alertdialog.",
    in: /multi-confirm(-long|-marks|-ampersands)?@(side-(asks|no|yes)|marks-ask|plain-asks)/,
    line: /layers: Slack \["dialog alertdialog"\], ours \["dialog dialog"\]$/,
  },
  {
    reason:
      "Escape in Slack's selection dialog closes only its list, or its question; ours closes the dialog too.",
    in: /@dialog-find-user|accessory@(dialog-chosen|dialog-press-picked|open-(focus|hover|pick))|multi-confirm(-long|-marks|-ampersands)?@(side-asks|marks-ask|plain-asks)/,
    line: /after step \d+ \((key Escape|wait 300)\): (focus\.\w+: Slack .*|layers: Slack \["dialog dialog"\], ours \[\]$)/,
    until: "the pull request of fix/selection-dialog-escape-list",
  },
  {
    reason:
      "After a no in the selection dialog, Slack focuses the dialog and ours its Confirm button.",
    in: /multi-confirm@side-no/,
    line: /focus\.(target: Slack null, ours "confirm-1"|role: Slack "dialog", ours "button"|name: Slack "Pick stages", ours "Confirm")$/,
    until: "the pull request of fix/selection-dialog-escape-list",
  },
  {
    reason:
      "Escape in a select's confirm dialog leaves nothing focused in Slack; ours gives the focus back to the field, as both do for a checkbox.",
    in: /(select|input)-confirm@pick-asks/,
    line: /\(key Escape\): focus\.\w+: Slack missing, ours /,
  },
];

/** The differences no entry explains. Adds the entries that were needed to `used`. */
export function unknownDifferences(
  name: string,
  lines: string[],
  used: Set<KnownDifference>,
  known = KNOWN_DIFFERENCES,
): string[] {
  return lines.filter((line) => {
    const matches = known.filter((k) => (!k.in || k.in.test(name)) && k.line.test(line));
    // Two entries for one difference leave each without need of the other, so neither counts.
    if (matches.length === 1) used.add(matches[0]!);
    return matches.length === 0;
  });
}

/** The entries that no replay needed. */
export const staleDifferences = (used: Set<KnownDifference>, known = KNOWN_DIFFERENCES) =>
  known.filter((k) => !used.has(k));
