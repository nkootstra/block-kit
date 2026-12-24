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

const PEOPLE = /(users|conversations|channels)[-_]select|optional-inputs|multi-selects@pick/;

export const KNOWN_DIFFERENCES: KnownDifference[] = [
  // How the two sides are observed.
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
    in: /timepicker|static-select\/many-items/,
    line: /option-\d+\.selected: Slack missing, ours "false"$/,
  },
  {
    reason: "The same, so once Slack's long list scrolls, its first rows are others than ours.",
    in: /static-select\/many-items@scroll-field-1/,
    line: /option-1\.selected: Slack "false", ours "true"$/,
  },
  {
    reason: "The same, and Slack counts a group's heading as an option.",
    in: /option-group\/many-items/,
    line: /option-\d+\.selected: Slack ("false", ours missing|missing, ours "false")$/,
  },
  {
    reason: "A tooltip or card left over from the capture before this one.",
    in: /scroll-menu-1|poke-emoji-1|file_input|user-mention\/default|list\/many-items|context\/many-items|citation|message-mention/,
    line: /(before the first step|after step \d+ .*): (tooltip: Slack "[^"]+", ours null|layers: Slack \["popover"\], ours \[\])$/,
  },
  {
    reason: "An earlier capture left Slack's list open, so the first click closed it.",
    in: /multi_(static|users)_select\/modal-input@submit|multi-static-select\/many-items@scroll-field-1/,
    line: /(before the first step|after step 1 \(click field-1\)): (layers|field-1\.expanded|option-\d+\.selected): /,
  },
  {
    reason:
      "The Builder puts its own block options buttons in the Tab order (builder-modal-block-options).",
    in: /accessory@enter-button-1|many-items@tab-link-1|modal\/form@tab/,
    line: /\(key (Shift\+)?Tab\): (focus\.\w+|tooltip): /,
  },
  {
    reason: "The sender's name is the Builder's: a click focuses the region around its preview.",
    in: /@poke-sender-1/,
    line: /focus\.\w+: Slack ("page"|null|"region"), ours missing$/,
  },
  {
    reason: "The Builder doesn't honor focus_on_load (builder-modal-focus-on-load).",
    in: /dispatch-rich-text@type/,
    line: /focus\.\w+: Slack missing, ours /,
  },
  {
    reason: "The Builder's modal and Slack's table keep 8px for a scrollbar.",
    in: /optional-inputs@submit|table\/long-content/,
    line: /scroller-1\.(clientWidth|scrollWidth|scrollLeft): Slack \d+, ours \d+$/,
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
    reason: "Our open sort menu's text includes its Sort heading.",
    in: /data-table/,
    line: /focus\.name: Slack "AscendingDescending", ours "SortAscendingDescending"$/,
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
    in: /(users|conversations)_select\/.*@(pick|submit|dialog-)|conversations-select@dialog-find-user|@pick-confirm-(users|conversations)|optional-inputs@submit/,
    line: /activeOption: Slack "<member>", ours null$|option-1\.(disabled: Slack missing, ours "true"|selected: Slack missing, ours "false")$|(\(key Enter\)|\(click submit-1\)): (layers: |field-\d\.(expanded|value): ).*|(field-1\.value|focus\.\w+|field-\d\.value): Slack ("1 selected"|null|"combobox"|"Select users"), ours /,
  },
  {
    reason: "Slack's field holds no text while its choice shows over it (typed-select-keyboard).",
    in: /select|modal\/form@/,
    line: /field-\d\.value: Slack ("undefined"|""), ours "[^"]+"$/,
  },
  // What differs for a reader. Each waits for a decision, a capture or a fix.
  {
    reason: "Slack keeps the focus on a pressed button.",
    until: "#760",
    in: /@(click|enter|poke|space|tab)-button-\d$/,
    line: /focus\.\w+: Slack ("preview"|"button-\d"|"button"), ours missing$/,
  },
  {
    reason:
      "Slack marks a button disabled for a moment after a press. Needs a capture of two quick presses.",
    in: /@(click|enter|poke|space|tab)-button-\d$/,
    line: /button-\d\.disabled: Slack "true", ours missing$/,
  },
  {
    reason: "Our pager's arrows were disabled natively, not with aria-disabled.",
    until: "#766",
    in: /data-table\/many-items/,
    line: /page-\d\.disabled: Slack "(true|false)", ours missing$/,
  },
  {
    reason: "Slack focuses a clicked card, emoji or video overlay that has no role or name.",
    in: /@poke-(card|emoji|video)-1/,
    line: /focus\.\w+: Slack ("preview"|null|""), ours /,
  },
  {
    reason: "Slack shows a card over a hovered link in a task card; ours has none there.",
    in: /task-card@poke-link-1/,
    line: /layers: Slack \["popover"\], ours \[\]$/,
  },
  {
    reason: "Our chart menu shows Copy as image disabled.",
    in: /area-multi-series|chart-table-modal/,
    line: /menuitem-3\.disabled: Slack missing, ours "true"$/,
  },
  {
    reason: "Tab stops at the region around our chart's table, at the table itself in Slack.",
    in: /@table-focus-tab-2/,
    line: /focus\.(role|name): Slack ("table"|"Series ).*, ours ("region"|"Twelve series")$/,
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
      "The arrow keys start from the chosen time in Slack's date and time picker, from the top in ours. The recording is also an hour ahead of UTC.",
    in: /contexts\/datetimepicker/,
    line: /(layers\.0\.scrollTop|activeOption|option-\d+\.selected|field-\d\.value): Slack /,
  },
  {
    reason: "Slack announces the row it highlights while you type; ours only draws it.",
    in: /static_select\/actions@typeahead|external_select\/actions@type/,
    line: /activeOption: Slack "[^"]+", ours null$/,
  },
  {
    reason: "Enter closes the list of Slack's multi-select; ours stays open.",
    in: /multi_static_select\/modal-input@(add-remove|submit)/,
    line: /\(key Enter\): (layers|field-1\.expanded|option-\d\.selected): /,
  },
  {
    reason:
      "A click on another select only closes Slack's open list; ours opens the other (outside-click-only-closes).",
    in: /selects@outside-click/,
    line: /\(click field-2\): (focus\.\w+|layers|activeOption|field-2\.expanded|option-\d\.selected): /,
  },
  {
    reason:
      "Slack's file input opens its Add file dialog; ours opens the system's file picker (file-input-slack-dialog).",
    in: /file_input\/modal-input@poke-file-1/,
    line: /(focus\.\w+|layers|tooltip): Slack /,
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
