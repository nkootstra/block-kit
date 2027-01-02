# Visual comparison against Slack

Every fixture in `fixtures/` can have a `*.reference.html.br` next to it: a DOM snapshot of Slack's
own rendering, frozen from [Block Kit Builder](https://app.slack.com/block-kit-builder) with every
computed style inlined. `compare.ts` screenshots that snapshot and our rendering of the same payload
and pixel-diffs them.

A snapshot is stored brotli-compressed (about 13 times smaller than the HTML), and `referenceFile.ts`
is the only code that reads or writes the file: everything else sees the HTML text. Git can't diff the file; print a snapshot with
`bun tools/visual/src/referenceFile.ts <name>` (for example `message/approval@open+dark`).

`<fixture>.lock.json` holds, for each reference of a fixture, a hash of its text, a hash of the payload
it was captured from and the day of the capture. The keys are what follows the fixture in the
reference's name, such as `"@open+dark"`, and `""` for the plain one. `references:check` fails on a
reference that was edited by hand, whose payload changed or that has no entry, and on an entry without
a reference. The import writes the file (`src/lock.ts`); there is one per fixture so that two pull
requests that add recordings don't conflict.

A branch from when all entries were in one `fixtures/references.lock.json` moves over while merging
main. Git leaves the old file in place as a conflict, and one command copies the branch's entries out
of it, drops those the branch removed with their recordings and deletes it. Solve conflicts in recordings
first, and don't delete the old file yourself, because the branch's entries go with it:

```bash
git merge origin/main
bun tools/visual/src/splitLock.ts
git add fixtures && git commit
```

## Compare

Start the playground, then run the comparison from the repo root:

```bash
bun run --cwd apps/playground dev
```

```bash
bun run compare
```

CI compares against a built playground, which draws the same and loads much faster: a page of the
dev server loads every module by itself, hundreds of requests per fixture. To do the same, build and
serve it instead of starting the dev server, and build again after every change:

```bash
cd apps/playground
bunx vite build --minify false
bunx vite preview --port 5180 --strictPort
```

Stop it before you check references for drift or capture them (`drift --pixels`, `bun run capture`).
Those need this checkout's dev server and refuse a built playground, which can't show that it's this
checkout's current code.

Leave out `--minify false` and a few state styles read differently, because minifying rewrites CSS
values.

- `bun run compare -- catalog/container` compares only fixtures under a prefix.
- `--scale=2` renders both sides at twice the pixel density, for sharp images such as the landing
  page's comparison (`apps/site/src/assets/proof`, one set from `message/deploy-approval` and
  one from `message/deploy-approval@dark`, shown with the page's theme). Both sides are cropped to
  the same box as at 1x. Baselines are recorded at 1x, so it can't be combined with `--check` or
  `--update-baseline`.
- `bun run compare:check` fails when a fixture regresses past its baseline (0.1 pp tolerance).
- `--shard=2/4` compares one slice of the fixtures: every fourth one, starting from the second.
  CI checks a pull request in eight slices at once; a slice can't update the baseline.
- `--workers=4` compares four references at a time, each in a browser of its own, with the same
  result as one at a time. CI does this. A browser that crashes, or takes longer than two minutes
  over a reference (`--timeout=<seconds>`), fails that reference: its row in the report has an error
  and no mismatch. The
  rest is still compared, and the run ends with exit code 1, also without `--check`.
- The emoji we draw come from the installed `emoji-datasource-apple` and `-google`, the files the CDN
  serves to users, so the comparison doesn't ask the CDN for them. When the package moves to another
  version of a set, move the one in `tools/visual/package.json` too; a test fails until you do.
- Fonts, and images on another site such as Slack's app icon and its emoji, are fetched once per run. One
  that the network drops or cuts short is asked for up to three times, and the log shows each try. If
  it still doesn't load, on either side, the reference fails with an error that names the side, the
  file and what's wrong with it, because a comparison without it says nothing.
- When Slack changes an image under the same URL, there is nothing to update: the check reads whether
  a PNG is whole, not which picture it shows, and both sides get the same file. When Slack starts to
  serve another kind of image, the error says so: add that kind to `imageProblem` in
  `src/remoteImages.ts`. When Slack removes one (HTTP 404), recapture the references that show it.
- `--update-baseline` records the current mismatch in `fixtures/visual-baseline.<platform>.json`
  and the flagged text runs in `fixtures/text-baseline.<platform>.json` ([Text runs](#text-runs));
  `--update-baseline=lower` only adds new fixtures and lowers improved ones. Both also update each
  fixture's own baseline ([Colors and sizes](#colors-and-sizes)).
- `bun tools/visual/src/merge-baseline.ts --update-baseline[=lower] <report.json>...` records the
  baselines from the `test-results/visual/report.json` of every slice of a sharded run, as one full
  `--update-baseline` run would. It fails and writes nothing unless the reports hold exactly one
  result for every reference, so a missing slice can't drop fixtures from the baselines.
  `--platform=linux` picks the baselines to write when the slices ran on another platform.
  `--compared=<commit>` is for a main that moved while the slices ran: when references changed since
  that commit, it writes nothing and exits with 3, and CI leaves the recording to the newer run.
- `--references=<dir>` compares the references in another directory laid out like `fixtures/`
  (only those; payloads and probes still come from `fixtures/`), and `--out=<dir>` writes the
  images, `report.json` and `index.html` there instead of `test-results/visual/`, filtered or not.
  `drift.ts --pixels` uses both. `--references` can't be combined with `--check` or
  `--update-baseline`, whose baselines record the committed references.

Open `test-results/visual/index.html` for side-by-side reference / ours / diff images.

Every reference records Lato 3, the Lato the package ships (`packages/block-kit/fonts`). The
reference side gets every snapshot's `@font-face` rules pooled, one per family, weight and style,
because a few snapshots were taken before all of Slack's fonts had loaded. Ours gets the same pool
without Slack's Lato, so it's drawn with the package's own (`src/fontFaces.ts`). A reference on any
other Lato would measure ours against glyphs the package doesn't ship, so it's refused, not given
files of its own. `references:check` lists each committed one with its files and fails, compare.ts
stops on one, and the drift check stops on a capture that records one, listing every such capture,
also with `--exit-zero`. If Slack serves a new Lato, ship it in the package and
update `src/fontFaces.ts` before recapturing.

Chromium snaps borders and glyphs to whole pixels from where each box lands, so the same layout
can draw differently if the two roots start at different fractions of a pixel. A dialog Slack drew
166.5px tall, for example, sits on a whole pixel in the reference, while ours is centered in our
window and starts at .75. Before taking ours, the comparison moves our root by less than a pixel
(`src/subpixel.ts`) so it starts at the same fraction as the reference's root. It only offsets the
root: nothing is scaled, and nothing inside moves relative to it. A difference that remains is a
real layout difference. With an open menu or popover only the root moves, not the popovers: ours
sit on whole pixels, as Slack's do, so a dialog centered on a half pixel would otherwise have its
list half a pixel off it (`contexts/multi_static_select/accessory@open-hover-option-1`).

Both sides are screenshotted once fonts and images have loaded, and ours once every code block has
its colors: a block that names a language is marked `data-sbk-highlighting` until Shiki and the
grammar arrive. Both sides draw the same 15px scrollbar, except where Slack's takes no room in the
references, which were captured with overlay scrollbars: a chart's, a table's and a code block's
scroller get none on either side.

Chromium redraws only the part of a page that changed, and a chart's curves and slanted
lines come out slightly different where such a redraw cuts through them. The same commit could then
measure a pixel or more apart from one run to the next. `launch.ts` turns that off
(`--disable-partial-raster`), so both sides are always drawn whole.

Chromium also makes a small copy of an image from a larger one it already has, if there is one, and
otherwise from the file, and the two differ in color. Where a page shows one file at two sizes, such as
the photo in `extra/context/slack-file`, the order in which its threads drew them then decided how
the small one looked. `imageSizes.ts` gives each size a URL of its own (`?sbk-size=…`) on both
sides, so every size is made from the file.

`snapshot.js` freezes a wrapping flex row 1/64px per item wider than Slack laid it out, so its last
item can't drop to a second line on replay. That moves the items of a centered or right-aligned row,
such as a chart's legend, by a fraction of a pixel. `compare.ts` takes the extra width back from
those rows (`src/rowAllowance.ts`), and only where the row is wider than its parent by exactly that
much and its items stay on their lines, so a legend that really is out of place still shows.

A chart's vertical title turns around its own middle. Where its width ended on half a 1/64px, the
snapshot froze it half a unit wider (the next paragraph says why), while `transform-origin` still
holds the middle of the exact width. That is 1/256px beside the middle of the box, and it can move
one letter of the title (`extra/charts/area-twelve-series`). `compare.ts` moves the origin to the
middle of the box before it loads the reference (`src/titleMiddle.ts`), and only where the exact
width ends on that half. A title Slack turned around any other point keeps it.

The references were captured on a screen with two device pixels to a CSS pixel, where Chromium lays
out in 1/128px. A width that ends on half a 1/64px can't be laid out on the comparison's screen, so
it is frozen rounded up. Where two of them fill a row, the row comes out 1/64px too long and the
button after a section's text starts that much late. `compare.ts` takes it back from the box that
fills the row (`src/exactStarts.ts`), and only where the reference itself shows the rounding: the
exact width, twice the `transform-origin` or the newer captures' `data-sbk-width`, ends on a half,
and the row is too long by exactly those halves. A table gives a unit back where a column that ends
on a half is that much narrower when the reference's own table is laid out without its frozen
widths, as with an emoji, which Linux draws 14.998px wide at 15px
(`extra/fidelity/table/typed-emoji`). So does one that is as wide as its longest words, because it
doesn't fit its place (`extra/fidelity/table/long-content`). A table stretched to fill its place, as
in its full view, shares the extra width by how wide each column's text is, so half a unit of text
grows to as much as 2/64px (`extra/fidelity/table/rows-30@full-table`). Slack's page does the same: in
the Builder the second column of that table starts at 416.4375px at two device pixels to a CSS pixel
and at 416.46875px at one, where ours starts on such a screen too. Those columns get the widths the
reference's own table has without its frozen ones, if none is further off than 3/64px. So a
width of Slack's own that close to the table's isn't told from rounding; ours is compared as it is.
A table with widths of Slack's own and a row of columns that shrank stay as they were frozen
(`catalog/reference/fallback-canary`), as nothing in the reference tells which way each one was
rounded: Chromium rounds the columns of that row down at one width and up at another.

A button's label in Arabic, Japanese or another script Slack-Lato doesn't have is as high as the
system's font makes it, in whole device pixels: 18.5px for an Arabic one on the Mac the references
come from, and 18px at one device pixel to a CSS pixel, in the Builder as in ours. Linux has another
font. `compare.ts` lets such a label take the height of the font that draws it
(`src/labelHeights.ts`). The button keeps its recorded size, and so does any label with a line height
of its own. So does a label more than 1.5px higher or lower than that font makes it: the recorded
Arabic and Japanese ones, 18.5px and 19.5px, are 17px and 18px on Linux, and anything further off may
be a height Slack set. One it sets within 1.5px doesn't show.

A link's card is 12px above the link, on a whole pixel. On the capture's screen a 13px link in a
19.5px line is half a pixel lower than at one device pixel to a CSS pixel, which can put its card on
the next pixel (`extra/fidelity/plan/link-details@link-card`). `compare.ts` lays the reference out
at both, and moves the card to where that rule puts it here (`src/linkCard.ts`), only where it is
exactly where the rule put it there. Ours is not looked at, so a card of ours that is a pixel off
still shows.

Where Slack keeps an emoji as a character (a table's cells, `emoji: false`), the system's font draws
it. The references record the width Apple's has on the screen they were captured on: exactly the
font size, from 12px up. Linux's Noto Color Emoji is 136/109 of it, so an emoji there was cut off in
Slack's frozen boxes. On Linux `compare.ts` gives both sides a font rule that scales that font back
to the font size (`src/emojiWidth.ts`). It reads the two numbers from the font file at the start and
stops when it can't. The rule also gives the font the ascent and descent of Apple's, constants in
that file, because they set how high a line is where the line height is `normal`: the label of a
button with an emoji is 17px high in the references and was 16px on Linux. Only the system emoji's
size changes: another character, font size or place of ours is still reported. A character that is
text unless U+FE0F follows (⚠️, ❤️), or that is joined with another emoji or a skin tone (👩‍⚕️, ☝🏽),
gets the same width through a font of its own, on both sides alike and in code too. In an element
that also has one as text (a bare ⚠) all of these keep the width Linux gives them, as do that bare
character, whose width on a Mac isn't Linux's either, a keycap (1️⃣), and in code an emoji like ✅
that no such character stands beside. A local run on a Mac gets no rule and draws as before: at one
device pixel to a CSS pixel Apple's emoji is 3 to 4 px wider at 15px than the references have it, so
`extra/fidelity/data-table/typed-emoji` and `extra/fidelity/text-object/emoji-false` differ there.

`extra/fidelity/text-object/emoji-in-blocks` differs by 5 pixels in light and 21 in dark, all of them
in its emoji: Slack's emoji files are 44px wide and ours 64px, so the two are scaled down to a line
of text differently. That stays, on purpose: the package uses the public 64px images and gets no 44px
set of its own. Both are drawn in the same place, also on a screen with two device pixels to a CSS
pixel, which the comparison doesn't draw (`src/interaction/text.browser.ts`). The photo is equal, now that ours has exactly the size Slack gives an image.

CI keeps `fixtures/visual-baseline.linux.json` itself (`.github/workflows/visual.yml` says how).
`visual-baseline.darwin.json` is for local runs only; keep it current with
`bun run compare -- --update-baseline`.

### Hinting on

`launch.ts` turns Chromium's font hinting off (`--font-render-hinting=none`), so Linux lays text out
with the fractional advances the references were captured with on macOS. A font file that loses its
hinting measures the same there as one that has it, though, so the comparison can't tell. With
hinting on it can. When #591 replaced the unhinted Lato files, they measured 2.61% mean mismatch on
a quarter of the fixtures, against 0.73% for Slack's. #770 then let a reference's boxes follow their
hinted text, which took Slack's files from 0.305% to 0.032% (December 2026, run 51569513041). The
current figures per fixture are in `fixtures/visual-baseline.linux-hinted.json`.

Hinting on means full hinting, what headless Chromium does when it isn't told otherwise: each letter
is as wide as its hinted outline, a whole number of pixels. That isn't what most people on Linux see.
Desktops usually ask for slight hinting, and with that, as on a high-density screen, Chromium gives
text the widths it has on macOS. So this comparison is a check on the hinting in the font files, and
the most Linux can do to a layout, not a picture of a typical Linux screen.

`--hinting` compares with hinting on and reads and writes its own baselines,
`fixtures/visual-baseline.<platform>-hinted.json` and `text-baseline.<platform>-hinted.json`. The
references' boxes have the widths macOS gave them, and hinted text is a few pixels wider or
narrower, so a label that filled its box could wrap. Each reference is therefore also laid out
without hinting, and text that takes one line there is kept on one line (`src/hintedLines.ts`). A
chart's rotated axis title turns around the middle of its box, so one that exactly fills its box
there gets the width of its hinted text and turns around the middle of that, as ours does; one Slack
sized or turned differently keeps its box.

Other boxes that are only as wide as their text follow it too (`src/hintedSizes.ts`): the app's name
and the APP badge, buttons, table columns, the Enter key in a list's highlighted row. Which ones is
read from the reference alone. Without hinting, a box is let go of its frozen width, and it follows
its text from then on if nothing in it moved; a box Slack gave a width of its own moves, and keeps
it. Paddings, borders, gaps, font sizes and least widths stay as recorded, so one that is wrong in
ours still shows (`src/hintedSizes.browser.ts`). A box that fills its room keeps filling it, and what
an automatic margin pushed to the end of a row, such as a column header's caret, stays there. Some
sizes stay frozen and count as differences: a popover's or dialog's own width and place, except the
tooltips and cards below, most heights, how far a list was scrolled, and a chart's drawing. A line
or area chart ends half its last label's width short of the edge, so ours measures that label
without hinting, as wide as macOS drew it when Slack's chart was recorded (`src/hintedCanvas.ts`).
Only the comparison does: in a browser with full hinting the package takes the hinted width, which
fits the label drawn there, so its points stand a little to the side of these. How far depends on the
label: with "2026-12-25" it is 2.3px.

Columns that Slack's page shrank to fit their row (`catalog/reference/fallback-canary`) are freed
together (`src/hintedShrink.ts`), because each one's width depends on the text of the others. The
recording doesn't say what they shrank from, so that is tried: the width of their text, or that of
the row. They are freed only if, without hinting, they then shrink to the widths Slack recorded,
within 0.07px. Two columns or more must have shrunk, to different widths. None may be as wide as
what it holds or have been stopped by a least width, because a fixed box beside text that fills its
room, such as a time picker, can look the same.

What scrolls sideways can be wider or narrower than what Slack scrolled, such as a table, whose
columns follow their text. Every container recorded at its end, a code block or a chart as well as a
table, is scrolled to its end again, wherever that is now (`restoreScroll` in `src/scrollers.ts`);
any other offset is replayed as recorded.

A long text can take a line more or fewer than without hinting. The boxes around such a text get
their height back from what they hold, so a field under a label that takes an eighth line moves down
as ours does (`src/hintedHeights.ts`). The same proof applies: only a box whose frozen height can go
without anything moving when there is no hinting. Everywhere else, and in popovers and dialogs,
heights stay as recorded.

A tooltip or a link's card that is sized by its text is placed again too (`src/hintedTooltip.ts`),
by the rule that placed it without hinting: its middle over its control's, or its right edge on its
control's, on a whole pixel. Its control is the one that had the recorded input, or else, as after
recorded steps, the only one that Slack marked with a tooltip's id (`aria-describedby`). If Slack
marked none, as for a link's card, or several, it is the one those steps left the pointer on. A card
with a width of its own, such as a citation's, keeps that width and only follows its link. One no
rule explains, such as a tooltip the window's edge pushed aside, keeps its width and place. Captures
from December 2026 on record where the window's edges were (the meta's `room`), so a tooltip that
stands at one stays frozen even if it was hardly pushed.

Text that Slack wrapped can still break at another word, and hinted glyphs land elsewhere than in
ours by a fraction of a pixel, so the score measures changes, not fidelity. CI runs it on every pull
request that runs the comparison, on a quarter of the fixtures (a label change skips it once it
passed for that commit): `--sample=1/4`
keeps a reference when a hash of its name says so (`src/sample.ts`), so adding or removing
references never moves the others in or out of the sample, and `--shard=1/2` and `2/2` split it into
two jobs of about 2 minutes, next to the required slices. The job `compare, hinting on` isn't
required and never fails the workflow, on a regression or otherwise: its step summary lists the
fixtures that moved beyond the tolerance against the base branch's hinted baseline (`changes.ts`).
On main, `record` rewrites that baseline from the two slices
(`merge-baseline.ts --hinting --sample=1/4`), increases included; when a slice is missing it leaves
it as it was and still commits the main baseline.

```bash
bun run compare -- --hinting --sample=1/4
bun tools/visual/src/changes.ts --title="Hinting on" \
  --baseline=fixtures/visual-baseline.linux-hinted.json test-results/visual/report.json
```

On macOS hinting changes nothing, so a local `--hinting` run draws what a plain one does; run it in
the Playwright image (`mcr.microsoft.com/playwright:v1.66.1-noble`) to see Linux's.

Fixtures only show sample images from `cdn.block-kit.dev/samples/` (see
[`fixtures/assets/samples/CREDITS.md`](../../fixtures/assets/samples/CREDITS.md)). The comparison,
the renderer and the interaction tests serve them from `fixtures/assets/samples/`
(`src/samples.ts`), also when a reference loads them through Slack's `slack-imgs.com` proxy, so
they never download them.

## Text runs

The pixel diff scores a whole fixture with a per-pixel threshold, so it can't see a color a few RGB
steps off, a 0.5px border or a run that moved by a pixel or two. Every fixture therefore also gets a
text-run check (`src/textRuns.ts`):

1. The text a person sees on both sides becomes runs, positioned relative to the rendered root
   (`src/collectTextRuns.ts`): one run per line a text node paints on, so wrapped text, a `<pre>`'s
   newlines and lines broken by `<br>` all compare line by line. Text nodes side by side in one
   element read as one. Text an ancestor (or its own element) with `overflow: hidden`, `auto` or
   `scroll` cuts off entirely (a time list's options scrolled out of its box, the lines a clamped
   table cell hides) isn't on screen and isn't read; a line an edge only cuts through still is.
   Neither is visually hidden text (`clip-path: inset(50%)`, a collapsed `clip`, a box of 1px or
   less that hides its overflow) or text whose opacity multiplies to 0. A field reads its value,
   or its placeholder in the `::placeholder` color while it's empty, laid out in the field's box:
   on one line for an `<input>`, which never wraps whatever its `white-space` says, and at the
   height of the baseline a copy of the field has, since an `<input>` places an emoji differently
   than a box with the same line height does. A placeholder also has the font, fill, opacity and
   the shift of a `transform` of `::placeholder`. A reference captured before snapshots kept placeholder colors
   paints them in the browser's gray, so their color isn't compared.
2. Runs are matched in order by their text, with a longest common subsequence, so a run only one
   side has doesn't shift the rest.
3. Each pair is compared by position and width (±0.5px; a height also by the whole pixel the
   browser paints the text on, which can be one apart where the layout is half a pixel apart, but not
   where a transform turns, scales or moves the text by part of a pixel up or down, is announced by
   `will-change` or animates, nor under `contain: paint` or `content-visibility: auto`: there Chromium
   chooses the pixel before it places the text. A label in an `<svg>` counts from the pixel the
   `<svg>` is on), font size, weight and style, and color as painted: the color, faded by the opacity
   of the element and its ancestors, blended over the backgrounds behind it, which fade along with
   their own elements. `rgba(29, 28, 29, 0.7)` on white and `#616061` count as the same color.
   Whether the run is in a link that shows a card with its address on hover is compared too
   (`link-card`): Slack marks those links in its markup, also at rest. What the card says and where
   it opens only shows in a reference with the card open. A link without visible text, such as only
   an emoji or an image, has no run, so its card isn't seen.

Each line of the output ends with `text <matched>/<reference runs> matched, <n> flagged`, where every
differing property and every run only one side has counts once. A filtered run lists the flagged runs:

```text
  0.05%  extra/input/text-inputs  ref 510x304  ours 474x304  text 8/8 matched, 1 flagged
         color "We'll only use this for receipts.": Slack rgb(94, 93, 96), ours rgb(97, 96, 97)
```

`fixtures/text-baseline.<platform>.json` records each fixture's findings next to the pixel baseline,
one key per finding: `<property>|<text>|<occurrence>`, such as
`color|We'll only use this for receipts.|0`. The occurrence counts earlier runs with the same text,
and a run only one side has is keyed `missing` or `extra`.

- `--check` fails on any finding a fixture's text baseline doesn't list, even when the fixture also
  resolved another one, and reports the findings that disappeared. Layout is deterministic, so
  there's no tolerance.
- `--update-baseline` rewrites both baselines; `--update-baseline=lower` adds new fixtures and drops
  resolved findings, but never adds a finding to a fixture it already lists.
- `--text-baseline=<file>` checks against another file, as `--baseline` does for pixels.

### Motion

`capture.js` holds what loops, such as a running task's sparkle or a button's spinner, a quarter
through its cycle while it takes a snapshot, so two captures of the same thing are equal. There a
pulse is halfway between its two colors, where the package's own rests when its animations are off,
as they are in the comparison.

A frozen render shouldn't move, so `snapshot.js` keeps transitions, animations, `cursor` and
`pointer-events` out of the inlined styles. It records them in the reference's meta instead, under
`motion`, keyed by each element's `data-ref`. The text-run check compares the motion of the nearest
element that transitions or animates behind each matched pair (`transition <property> <duration>
<easing> <delay>`), on Slack's side from the meta and on ours from the computed style. Differences
show as `<n> moving differently` on the fixture's line and as `motion` lines in a filtered run:

```text
         motion "Save": Slack transition background-color 0.08s cubic-bezier(0.36, 0.19, 0.29, 1) 0s, ours transition background-color 0.15s ease 0s
```

Motion is reported only: it isn't a text-baseline finding and never fails `--check`. References
captured before snapshots recorded motion have no `motion` in their meta, and their runs aren't
compared.

`bun tools/visual/src/inspect.ts <fixture> [--ours]` prints a box-model tree, which is the quickest
way to read the exact paddings, line heights and colors Slack uses.

## Colors and sizes

The pixel diff counts two grays as equal up to about 26 of 255 steps apart, and a line of one pixel is
less than the tolerance of a whole picture. A border in the wrong gray, a missing line or a button
without its hover tint therefore scored 0. So every picture is also searched for runs of 12 or more
pixels, in a row or a column, that have one color in Slack and one other color in ours, at least 4
steps apart in a channel (`src/colorPairs.ts`). Lines, borders and fills make such runs. Text, photos
and smoothed edges change color from pixel to pixel and hardly ever do. A control too small for such
a run, like the hover tint of a checkbox, isn't found.

A fill can also alternate between two shades one step apart, because the browser spreads a color it
can't show exactly over its pixels. Slack's hovered confirm button in dark is `#268762` and `#268862`
by turns, and no 12 equal pixels stand in a row there. So a run may also go up and down by one step,
if it's 16 or more pixels long and changes at least twice in every 8. A slow gradient doesn't: it goes
one way. Such a fill is reported once, by the lower value of each channel.

Pixels inside an emoji or image on both sides are left out (`src/pictureBoxes.ts`), because the sides
draw those from other files. An emoji or image only one side has is still found, and so are icons
drawn as SVG. Of what lies over an image, such as a menu, only the part beside the image is searched.

A filtered run lists each pair once, with its longest run, and its place in the picture:

```text
  0.00%  catalog/agents/plan@expanded  ref 512x420  ours 512x420  text 19/19 matched, 0 flagged, 2 color pairs
         colors #eaeaea>#ffffff: 111px down from 50,293
         colors #ffffff>#f2f2f2: 21px across from 112,16
```

The pictures don't show either that a message is a few pixels too tall: the shorter one is padded with
the page's background, and ours is taken at the size of Slack's. So the height of the preview, and the
width and height of a dialog and of each open popover, are compared too, and reported when they are 1px
or more apart (`src/boxSizes.ts`). The preview's own width isn't, because the playground sets it.

```text
  0.00%  catalog/rich-text/emoji  ref 512x57  ours 512x62  text 3/3 matched, 0 flagged, 1 sizes differ
         size preview height 56.5>62
```

`<fixture>.<platform>.baseline.json`, next to each fixture, records both for its references, by
what follows the fixture in the reference's name, as the lock files do. One file per fixture, so
repairs of two fixtures don't change the same file.

- `--check` fails on a pair or size the reference's baseline doesn't list, and reports the ones that
  disappeared. A pair is only its two colors: a second line in the same two colors isn't new. A size
  that changes is new, also when it gets closer. A reference without an entry is reported, not failed.
- `--update-baseline=lower` drops what disappeared and adds new references, but never adds a pair or
  size to a reference it already lists; `--update-baseline` rewrites them. What a Mac records stays
  out of git.
- CI records these files on main, so a pull request doesn't change them. There it also records a new
  pair or size that landed without the check stopping it, and lists it in the step summary of the
  `Record the baseline` job: left out, it would fail every pull request after it.
- `--fixture-baselines=<dir>` checks against the files in another directory. CI passes the
  `fixtures/` of the main the pull request was merged into for its run, so a repair that lands
  meanwhile doesn't fail it. Running it again compares with that same main; a new commit, or updating
  the branch, takes the newest. A pull request whose run was created between the merge of an accepted
  increase and its recording needs that too.
- On a pull request, each slice of the comparison writes what is new, what disappeared and what is in
  references without an entry to its step summary (`src/fixtureChanges.ts`).
- `@submit-errors` references, `--hinting` and `--scale` runs aren't checked.

## Icon fits

Our icons are our own drawings, and their numbers are never taken from Slack's. Where a simple shape
has to sit exactly where Slack's does, `src/iconFit/fit.ts` finds its numbers from pixels. A good fit
may end close to Slack's drawing; the record shows how it got there.

```bash
docker run --rm -v "$PWD:$PWD" -w "$PWD" mcr.microsoft.com/playwright:v1.66.1-noble \
  bash -c 'npm i -g bun && bun tools/visual/src/iconFit/fit.ts chevron-down --update'
```

- `src/iconFit/shapes.ts` has our construction of each icon, such as a line through three points, the
  numbers that leaves open, how far each may go, and the recordings that show the icon alone in its
  box. Read none of Slack's drawing to write it, and don't take narrow ranges around numbers you know.
- The script takes a picture of the icon in those recordings, in light and dark, at one and two device
  pixels to a CSS pixel. It reads the box and color of Slack's element, and nothing of its drawing.
- It then draws our construction with random numbers in the same place and colors, and moves them
  toward the pictures until all drawings agree. It does that three times from other random numbers.
  When the three don't end at the same ones, the construction or the recordings are wrong.
- Last, it looks around there for the best numbers of two decimals: few pixels more than 3 steps of
  255 apart at one device pixel to a CSS pixel, and a small distance in all pictures. It avoids numbers
  with which more pixels differ in some picture than with the icon the package had, by that count and
  by the comparison's own score. It measures the icon in the package for this, and never shows or uses
  its numbers. The record keeps these limits (`most`), and a later run takes them from there, so it
  ends at the same numbers. Delete an icon's record first to measure the icon in the package again,
  such as after a new recording. The pixels in a page can still differ by one from the ones here, so compare the pictures
  that show the icon too.
- `--update` writes the numbers, what the three searches found and how far the drawing is from Slack's
  to `src/iconFit/fits.json`, and what its author knew of our old icon before (`known`). A `note` in
  `shapes.ts` goes in there too: use it to say why an icon goes over a limit. A test
  fails when the icon in the package has other numbers.
- `calendar-corner` is only the corners of the calendar in a button and in a date field without our
  font. Slack's calendar is a character, which the browser puts on whole pixels, so the search finds
  its place and the rest of the frame too (`aside`), at eight device pixels to a CSS pixel.
- `clock` has a number for each size that says how far down the field's CSS moves it (`down`), because
  Slack's clock is a character too. The browser puts it on whole pixels, differently at 15px and 13px.
  Its recordings also count smoothed edges in the comparison's own score (`edges`). The comparison
  skips those by the pixels around them, which the shadow of a popup makes uneven.
- `clock-character` is the clock as a character of our own font, which the fields show, and `clock` the
  svg in its place on a page without the font. The browser puts the character on the same whole pixel as
  Slack's, so the search only needs it at eight device pixels to a CSS pixel. `build/icon-fonts.py` in
  the package has its numbers. `envelope-character`, `link-character` and `search-character` are the
  same for an email field, a URL field and a data table's filter.
- `chevron-down-13px` is only the line of the arrow at 13px, on the points of `chevron-down`. Run it
  again after that one.

Run it in the image CI uses, as above, because Chromium on a Mac paints edges a little differently.

## Reference names: states, themes and widths

A reference is a fixture captured in one state (`names.ts`):

```
<fixture>[@<interaction>][+mobile][+full][+dark]
```

- **No suffix:** light theme, desktop width, nothing opened. These are the 123 catalog references.
- **`@<interaction>`:** captured after interacting with the preview. Fixture-specific ones
  (`@expanded`, `@sort-asc`, `@page-2`, and the `@pick` references recorded with Actions Preview,
  which repeat the package payload test's clicks) are listed in `states.ts`. A reference whose
  interaction has no replay fails `states.test.ts`: compare.ts would compare our rendering at rest
  with it. Three apply to any fixture and act on its _first_ control of the kind:
  - `@open`: the first select, multi-select, time list, datepicker, datetime picker or overflow
    menu, opened. A section accessory's multi-select opens Slack's selection dialog, as `@dialog`
    does;
  - `@confirm`: the first button, with its confirm dialog open (put the `confirm` on it);
  - `@dialog`: a section accessory's multi-select, with Slack's selection dialog open.
- **`catalog/agents/message-feedback@pick-down`** shows the filled thumb after a click on Bad Response
  in the light and dark desktop previews.
- **`@hover-<target>`, `@focus-<target>`:** captured while real input holds one control: the
  pointer resting on it, or keyboard focus (so `:focus-visible` matches). `<target>` is a control
  address (below), such as `@hover-button-2`.
- **`catalog/data-visualization/area-multi-series@menu`** shows the chart's More actions menu with
  the View as table and Copy as image icons in both desktop themes.
- **`catalog/table/simple-table@actions`** holds the pointer over Datum 1 in both desktop themes.
  Download table shows a down arrow above a line beside the Copy table button.
- **`@submit-errors`:** a modal submitted with its fields as the payload leaves them. Block Kit
  Builder doesn't validate a modal: it sends the `view_submission` with required fields empty and
  shows no errors, so this records the submit's behavior and payload, not Slack's error styles.
  The renderer keeps the Slack client's checks (`validation.ts`). It shows the errors and sends
  nothing. For `extra/modal/required-multi-selects`, the Builder recording shows focus on Submit
  after the click. Clicking Submit in Chromium gives the same focus in block-kit.
  Its pixels aren't scored: compare.ts leaves it out of the visual baseline, `--check` and the
  mean, and checks only its text runs.
- **`@scrolled-end`:** the first horizontal scroll container that overflows (a chart's card, a
  table), scrolled fully to the right. A carousel has none since December 2026.
- **`@scrolled`:** a carousel after one press of its right arrow. Since December 2026 Slack shows
  one card at a time and the press shows the second (`{ click: "arrow-2" }`, which states.ts
  replays on ours); before then the gallery scrolled sideways by 356px, and the capture step did
  that by script because the Builder's Mobile preview's arrow took focus but didn't scroll (25
  October and 14 December 2026). A reference of the sideways gallery is replayed the old way until
  it's recaptured. `references:check` refuses a `@scrolled…` reference whose scroll containers are
  all at their start; a carousel of one card at a time has none.
- **At rest** (no `@` state), every scroll container starts at its start: `references:check`
  refuses a rest reference with one scrolled, which the Builder kept from an earlier item
  (`area-multi-series@mobile` was captured 60px scrolled after `@hover-menu-1+mobile`, 17
  December 2026). Every `@` state is exempt, since its input, steps or probe may scroll.
- A [behavior probe](#behaviour-probes) with `"snapshot": true` names its reference after itself
  (`@submit-short`).
- **`+mobile`:** the Builder's Mobile preview; ours is rendered at that width.
- **`+full`:** the content its horizontal scroll containers hide, shown in full ([Wide
  content](#wide-content)).
- **`+dark`:** the Builder in its dark theme (recorded as `theme` in the reference's meta); ours is
  rendered with `theme="dark"` (`?theme=dark` on the playground's render page), on the reference's
  page background.

The suffix parts always come in that order (`@open+mobile+full+dark`), so each state has one name;
`import.ts` and `references:check` reject any other spelling.

**Control addresses** (`src/targets.ts`) point at one control on both sides: `<kind>-<n>`, the nth
control of the kind in document order, counting from 1. The kinds are `button`, `overflow`,
`field` (a select, multi-select, time list, date picker, or either half of a datetime picker; a
section accessory's multi-select too, which Slack draws as a button that opens the selection
dialog), `checkbox`, `radio`, `input` (plain text, number, email and URL inputs) and a modal's
`submit` and `cancel`. Each kind has a selector per side, and where a control matches more than once (a picker's
wrapper and its input) only the outermost match counts. An address counts controls rather than
naming them by role and accessible name: the payload fixes the number and order of controls on
both sides, while the names differ (Slack's static select is a combobox named after its
placeholder, ours a button) and texts change with the fixture. It extends `@open`'s "first control
of the kind" to any control.

The other kinds cover what isn't a form control:

| Kind                 | What                                                                  |
| -------------------- | --------------------------------------------------------------------- |
| `link`               | a mrkdwn, rich text or markdown link                                  |
| `mention`            | a user, channel, user group or broadcast mention, resolved or not     |
| `card`               | a card (its buttons are `button`s)                                    |
| `arrow`              | a carousel's buttons, previous before next (`arrow-1`, `arrow-2`)     |
| `menu`               | the More actions trigger of an image block or a chart                 |
| `column`, `page`     | a data table's sortable column header, and its pagination buttons     |
| `more`               | a section's Show more toggle                                          |
| `action`             | a button in the message's hover toolbar                               |
| `option`, `menuitem` | an option of an open list, an item of an open menu                    |
| `confirm`, `deny`    | the confirm and Cancel buttons of an open confirm or selection dialog |
| `close`              | the close button of an open chart table modal ("View as table")       |
| `richtext`, `file`   | a rich text input's editor, a file input's button                     |
| `icon`, `feedback`   | an icon button; each of a feedback pair, positive first               |
| `collapse`           | a collapsible container's header                                      |
| `pill`, `task`       | a plan's or task card's status pill; a plan's task header             |
| `source`             | a plan's or task card's source link (once expanded)                   |
| `contact`, `expand`  | a contact card; an image block's title toggle                         |
| `sender`, `time`     | the message header's app name and time                                |
| `scroller`           | a block that scrolls itself (below)                                   |
| `video`              | a video block's player (the play overlay)                             |
| `chip`               | a multi-select's chosen option, as a token in the field               |
| `remove`             | a chip's "x", in the field or in the open selection dialog            |
| `tooltip`            | a tooltip showing, after a hover; counted in the open layers          |

`scroller` isn't a class: it's any element whose content overflows the way it scrolls
(`overflow-x` or `-y` `auto` or `scroll`), found by its computed style on both sides, which is what
a data table and a wide table or chart have in common (and a carousel, until December 2026). A file block has no actions in
either rendering, and legacy attachments' links are `link`s on ours. The Builder draws an attachment
in a preview of its own (Attachment Preview): only the first one, without the message's blocks, and
only its `blocks` (it rejects an attachment without them). So a fixture for an attachment has one
attachment and no `blocks` of its own; `capture.js` and the playground's render page then draw just
that. `capture.js` refuses `blocks` beside it, which the Builder would draw without the attachment.

A tooltip doesn't take the pointer (ours has `pointer-events: none`), so hovering one never
matches `:hover`: hover its trigger, then address the tooltip (`tooltip-1`) to snapshot or observe
it. A probe snapshot taken after a hover keeps the pointer there, also when a wait or a key comes
between them (hover, wait for the tooltip, snapshot); a click or a scroll after the hover moves it
away as usual. `compare.ts` counts ours (`.sbk-tooltip`) with the popovers, as Slack's capture
counts its own (`catalog/agents/message-feedback@tooltip-over-icon-1`).

`option`, `menuitem`, `confirm`, `deny`, `close` and `tooltip` are counted in the open layers rather than the message,
in page order: both sides portal them out of the message, and only the open layer has any. An
alert block has no close button in Block Kit Builder's preview, so its links are `link`s and
nothing else of it is addressable. Block Kit Builder shows neither a section's Show more (not
even for a 980-character section in a message or a 2990-character one in App Home) nor a message
hover toolbar, so `more` and `action` can't be
captured there; their Slack selectors stay guesses (targets.ts `UNVERIFIED`), and ours doesn't draw
the toolbar yet. The Builder draws the message header's `sender` and `time` as plain text, which
takes no focus (targets.ts `UNFOCUSABLE`): a `@focus-sender-1` stops with "can't take focus", and
the capture plan doesn't ask for one. A plan and a task card start collapsed on both sides, so
their sources, task headers and the links in their text exist only after a click on the `pill`:
a probe clicks it first (`{ "click": "pill-1" }`), and the plan proposes
`@expanded-hover-<target>` probes rather than plain hover or focus captures of them. A section
accessory's multi-select opens a dialog that takes the focus, with its field at rest; a probe that
reaches its options clicks the dialog's field next (`{ "click": { "role": "combobox", "name":
"<placeholder>" } }`), which opens the list.

A probe that picks from a users or conversations select types a filter first (`{ "type":
"slackbot" }` after opening it): the list's first entry is the person signed in to the Builder,
and `references:check` refuses a probe that would pick it. During a run `capture.js` keeps the
operating system's file picker from opening (a click on a file input or its label,
`input.click()`, `showPicker()`); Slack's file input opens its own "Add file" dialog instead.

A probe can fill a required rich text input (`{ "click": "richtext-1" }`, then `{ "type": "…" }`),
but not a file input, whose button opens the operating system's file chooser, or an external
select, whose options come from an app's options URL that Block Kit Builder doesn't have.

**Real input.** `compare.ts` holds the same input on ours: Playwright's pointer rests on the
control through the screenshot, or the control gets focus the way the capture gave it (a scripted
focus, after one Tab press when that isn't keyboard focus). In the Builder the capture always asks
for that Tab: Slack draws a button's focus halo (`c-button--focus-visible`) only for focus that
follows a key press it saw, and its own clicks between items undo that. The control doesn't have the focus during that
Tab: Slack's multi-select opens its list when it takes the focus, and Tab would pick the first row. The focus then scrolls the
control into view as the browser does for a user's Tab, on both sides, and every item, so each theme
too, starts from an unscrolled preview. A Tab into a text field
selects its value, and the snapshot records that selection (`data-sbk-selection`); a scripted focus
selects nothing, so `compare.ts` selects the same text in our focused field when it has none. A held reference records
the input in its meta (`input`), its controls' `data-ref`s (`targets`) and, as every snapshot does,
its motion. The meta also records which control had focus and whether it matched `:focus-visible`
(`focus`). Chromium draws no `auto` outline on a control a click focused, but the frozen copy, which
carries the control's `:focus` style inline without the focus, would draw one, so `compare.ts` takes
it off (`pointerFocus.ts`; Slack's radio, `catalog/actions/radio-buttons@pick`). Nor does it draw an
"…" in a text field that has focus, while the frozen field, which has none, would end in one:
`compare.ts` cuts off the text of the field the meta names instead (`focusedField.ts`; Slack's open
select, `extra/fidelity/static-select/long-content@open`). A field without that record keeps its "…".

Slack leaves the drawing of its radio to the browser, which also draws its focus ring and makes it
darker under the pointer. The frozen copy can hold neither: it has the ring in the color of the macOS
it was captured on, and no pointer. `compare.ts` gives that one color back to the browser and rests
the pointer on the copy too (`nativeControl.ts`; `catalog/actions/radio-buttons@focus-radio-1` and
`@hover-radio-1`). A ring in any other color and a control Slack draws itself stay as recorded.

### Wide content

A data visualization's card is at least 400px wide; in the 320px of the Builder's Mobile preview
its scroll container (`overflow-x: auto`) shows only the first 320px, and a table can
do the same. Three things cover what a frozen snapshot can't scroll to:

- **Scroll facts.** Every snapshot records each horizontal scroll container in the preview, in
  document order, in the meta's `scrollers`: its `data-ref`, `scrollWidth`, `clientWidth` and
  `scrollLeft`. `compare.ts` scrolls the reference's frozen copy back to `scrollLeft`, and for a
  rest reference pairs the containers that overflow with ours, in order, and reports where the
  content or visible width differs by more than a pixel, or where only one side scrolls, as
  `scroll` lines (reported, like motion). A container with `overflow: hidden` has no scrollbar, but
  the focus still scrolls it to a control it cuts off, as a Home tab's container does for the menu of
  a wide image. One that is scrolled is in the meta's `hiddenScrollers`, with the same facts, and
  `compare.ts` scrolls it back too. A container that is scrolled down, in the preview or in an open
  list, calendar or dialog, is in `scrolledDown` with its `data-ref`, `scrollHeight`,
  `clientHeight` and `scrollTop`, and is scrolled back as well. References captured before
  25 December 2026 have neither.
- **`+full`.** `capture.js` widens the preview by the most any of its containers hides, expands any
  container that still overflows (one with a width of its own) to its content, snapshots, and puts
  the page back. The meta records the widened width and `full: { widenedBy, expanded }`. Ours is
  rendered at the reference's width, and any container still overflowing is expanded the same way
  (`src/scrollers.ts`). The rest of the message lays out at the wider width on both sides, so the
  two stay comparable. It's a modifier rather than an interaction because it's a layout of the same
  state, like `+mobile`: `@mobile+full`, `@scrolled-end+mobile+full+dark` are all valid.
- **`@scrolled-end`** shows where the content ends and what Slack draws at the end.

**State styles.** A rest capture also records, for every control, what its `:hover`, `:active`,
`:focus` and `:focus-visible` rules change, as resolved values in the meta's `stateStyles` (keyed by
`data-ref`, with the address). A page script can't make `:active` match, and holding real input on
every control would take a capture each, so `snapshot.js` emulates the states: each rule with a state
pseudo-class gets a copy right after it in its sheet, with the pseudo-class swapped for an
attribute of the same weight (`[data-sbk-state~="active"]`), and the attributes go where the
browser would match (the control and its ancestors for hover and active; focus-within on the
ancestors for focus). The cascade then resolves as it would in that state, against every competing
rule; only the properties that change are kept, never Slack's CSS text, and the copies are removed.
`compare.ts` forces the same states on our control (`CSS.forcePseudoState` over the DevTools
Protocol, `src/stateStyles.ts`) and reports the differences as `state` lines, like motion: never a
baseline finding.

**Open states.** `snapshot.js` also freezes every open Slack popover or dialog it finds in the
Builder's `.ReactModalPortal` or `.c-sk-modal_portal` (where Slack mounts its selection dialog since
28 December 2026), and records each in the meta's `layers` (`kind`, and its box relative to the
preview):

- A **popover** (a select list, the calendar, the time list, the overflow menu) is placed in the
  reference where it sat relative to the preview, and the page is padded so one that sticks out to
  the left of the message still fits. `compare.ts` crops both sides to one box, relative to the
  message, that holds both sides' message and popovers (`layout.ts`), and moves our message away
  from the window's edge so our popover isn't pushed inward. A popover a few pixels off shows as a
  diff instead of shifting the whole image. The text check reads the popover's text too. Slack's
  calendar marks the capture day as today, so `compare.ts` renders ours with the page's clock set to
  that day (the `--is_today` date's `data-value`), not the day the comparison runs. A datetimepicker
  fills in the time of day when a date is picked, so a reference with one gets the capture time (the
  meta's `capturedAt`) instead. Slack reads its clock at the pick, a few seconds before the
  snapshot, so when the time field shows the minute before the capture's, ours reads the last moment
  of that minute (`clock.ts`). A payload with a date, a rich text `date` or mrkdwn's `<!date^…>`,
  gets the capture time too: Slack leaves the year out of a day within 182 days and can write
  "Yesterday" or "9 months ago". So its reference keeps comparing with the text it was captured with,
  whatever day the comparison runs ([dates](#dates-in-a-payload)). Ours shows it in Europe/Amsterdam, where the references were
  captured. `normalize.ts` pins every unresolved mention's placeholder bar to 120px and keeps the
  width Slack drew it at in `data-sbk-live-width`; a tooltip Slack placed over the hovered mention
  against those widths is moved as far as pinning moved the mention, onto another line if need be
  (`followBars.ts`).
- A **dialog** (a confirm dialog, the multi-select dialog) is centered in the window, so its position
  says nothing; it's compared on its own, against ours (`.sbk-confirm`, `.sbk-select-dialog`). A
  popover open over a dialog (the multi-select dialog's list) is moved into the dialog's layer at
  its offset from the dialog, and compared with the dialog alongside our list. Centered, a dialog's
  top falls on the quarter pixel the window's height leaves, and Slack places a list over it on a
  whole pixel, so the list's offset from the dialog follows the window (117 or 118px in
  `contexts/multi_static_select/accessory@open-pick-option-1`). snapshot.js records the window with
  any dialog (`meta.window`), and compare.ts draws ours in one that size (`layout.ts` `windowFor`);
  a reference captured before has none, and ours is drawn in the shared window.
  In the snapshot the modal a question asks about stands above it instead of behind it, so its
  shadow would darken the question's rounded corners; compare.ts leaves that shadow out. The question
  keeps its own, and a corner of ours that differs is still reported.

## Capture automatically

```bash
bun run capture message/approval
```

`bun run capture <prefix...>` (or `--all`) captures every reference under the prefixes (each
state, theme and width in the lock files), every fixture under them without a reference
yet, and every probe, in Block Kit Builder, without a person at the keyboard. A new fixture's other
states, themes and widths have no name there yet, so give each one whole
(`message/approval@open+dark`). A name no reference can have (`@dark+mobile`, `@hover-buton-1`) is
refused before anything is captured:

- It opens Playwright's Chromium on a persistent profile in `tools/visual/.auth/chromium` (ignored
  by git). The first run waits, 15 minutes by default (`--sign-in-timeout=<minutes>`), for the owner
  to sign in to Slack in that window; later runs stay signed in. Until the window is on the
  Builder (`app.slack.com/block-kit-builder`, where Slack returns after signing in) the runner only
  reads its URL: it doesn't reload, navigate or inject anything into the sign-in, workspace, SSO or
  2FA pages.
- The context bypasses the Builder's CSP, and an init script puts `snapshot.js`, `capture.js` and
  `observe.js` on the page before Slack's own scripts, so nothing is pasted. The script also sets
  the Builder's pane split to half (`bkb_layout`), which a 512px message preview needs, and the
  window is 1440px wide. An attachment and a fixture in
  `extra/wide` move the split themselves.
- `--profile=<dir>` uses another profile directory. The session file of an unfinished run
  (below) is kept next to it, as `capture-session.json`.
- Chromium runs with background throttling and occlusion detection off, and Playwright emulates
  focus, so a covered or background window keeps rendering frames and reports focus: the window
  doesn't need to stay in front.
- It follows every `window.sbkCaptureWaiting` instruction (`hover`, `move-away`, `click`, `key`,
  `type`, and raising the window) with Playwright's trusted pointer and keyboard. A click
  holds the button for 100ms, as a person does: released at once, a select with option groups opens
  with its first row highlighted or not by chance. A hover first moves the pointer off the preview,
  so the page sees it arrive. A fixture-specific interaction
  listed in `src/interactions.ts` (`<fixture>@<interaction>` with a probe's steps, controls named
  by address) is performed the same way, in every theme and width. A step names a member or channel
  by the placeholder import.ts redacts it to (`User One`, `channel-one`), which `capture.js` finds
  by ranking the Slack IDs the run's options and picked tokens have shown, as redaction does (a
  mention elsewhere on the page and an ID the payload itself uses don't count), and a calendar day relative to the day it runs
  (`today+1`). One that isn't listed is asked
  for at the terminal (do it in the window, press Enter); without a terminal the run stops. Add
  its steps to `interactions.ts` instead, to the same state `src/states.ts` replays on ours.
- A probe's references in another theme or width (`<fixture>@<snapshot>+dark`) are captured by
  running the probe again in it, only taking its snapshots. It takes all of them, also one with no
  reference in that theme or width. The run keeps and imports only those that have one or that you
  named; the drift report lists the others under "Left out". Capture such a reference by its whole
  name (`<fixture>@<snapshot>+dark`) to add it.
- When `capture.js` stops on something a reload fixes (a stylesheet that reorders the cascade,
  state kept from an earlier payload, a preview that never took the new one, a keyboard focus an
  earlier item marked), the runner reloads the Builder and resumes; after a slipped focus or held state it retries in place. One item may
  stop `--retries=<n>` times (3). Anything else stops the run, except a payload the Builder doesn't
  draw or Slack's server doesn't check (below).
- A snapshot that misses a weight of Slack's text font (400, 700 or 900) isn't saved; the runner reloads the Builder and
  takes it again. `snapshot.js` reads the font files from the list of files the page loaded, which
  Slack's telemetry clears on some loads, so the runner keeps a list of its own (`sbkResources`).
- What was captured survives a stop, a crash or Ctrl-C in the page's IndexedDB. Running the same
  command again resumes where it stopped, and captures again any item whose fixture payload changed
  in between. A run of other prefixes, or `--fresh`, starts over. The item list of the unfinished
  run, with a hash of each payload, is kept in `tools/visual/.auth/capture-session.json`.
- Ctrl-C writes what was captured (up to 20 seconds), stops the run and closes Chromium, also while
  it asks for a person at the terminal; a second Ctrl-C exits at once.
- Every way a run ends (finished, stopped, a crash, Ctrl-C, giving up on the last item) writes
  `test-results/capture/block-kit-refs-<session>.json` (`-partial` unless the run finished) from
  everything the Builder profile's IndexedDB kept, not only this process's items, and prints how
  many references, Actions Previews and recordings it holds. It isn't redacted yet, so it stays out
  of git, pull requests and issues. A run that ends with the page gone says so and prints the
  command that writes it later.
- `bun run capture --export` writes the same file (`-export`) from the stored session without
  capturing: it opens the Builder on the profile, reads the records and lists the give-ups the
  session kept. It touches neither the session, nor the records, nor `fixtures/`, so it is also
  the way to get the captures out of a run that hung or was killed. It takes `--profile=` and
  `--sign-in-timeout=` and nothing else.
- **A capture doesn't change the committed references.** The runner checks the result with
  `drift.ts --pixels` (printed, and written as `test-results/capture/drift-<session>.md`) and
  stops there: `fixtures/**/*.reference.html.br`, `*.lock.json`, `*.baseline.json`,
  `*.actions.json` and `*.behaviour.json` are as they were. The check renders ours against the committed and the
  captured side of every reference that drifted in markup ([Checking references against today's
  Builder](#checking-references-against-todays-builder)), so the report lists as drifted only what
  moves a comparison more than 0.1 point or gains a text-run finding;
  what differs only in generated ids or markup is counted as drifted in markup only. It needs this
  checkout's dev server (`bun run --cwd apps/playground dev`, or `--base=<url>`): a run checks for it
  before it captures anything and stops if nothing answers there, the server is another checkout's
  (the dev server says which one it serves, at `/__checkout`) or it's a built playground, which may
  be of older code. It renders each drifted reference twice, both sides at
  once: on a 200-reference sample (188 drifted) it added about 15 minutes on a busy machine.
  `--markup-only` skips it and reports every markup difference, as before.
- Read the drift report, then run the same command again with `--import`: it takes the kept
  session without capturing, and imports with `import.ts` only the references that move pixels,
  are new or were captured from a changed payload, plus every Actions Preview and behavior
  recording. Unchanged references, and those that drifted in markup only, keep their committed
  markup and capture day. One exception: a `@pick` and its fixture's `@open` (without theme or
  width) go in together, even when one of them doesn't move pixels. compare.ts reads a pick's list
  from the `@open` only when both come from the same capture run (`sameCaptureRun.ts`), and the
  pixel check judged the pick against the captured `@open`, so importing one alone would leave
  the pick's list out of our comparison. The import prints each reference it takes as a partner
  and the one it goes in with. The pixel check of the report is reused when nothing it read has
  changed (the session keeps it as `capture-pixels.json` next to the profile), so the import
  renders again only what the check couldn't compare. With `--markup-only` the import takes every
  reference that drifted in markup.
- A drifted reference the pixel check couldn't compare (`drift.ts` exit 2: it failed to render on
  a side, even on a second try) is never imported. The run lists it (the drift report too, under
  "Not compared") and exits 1, as after a give-up; `--import` renders it again first. An import
  ends the session even then, so the next run starts over; the export in `test-results/capture`
  still holds the reference, for `drift.ts --pixels` or a capture of its own. Until an import the
  same command exports the session again (`--fresh` captures again). `--no-import`, the earlier
  opt-out, is still accepted and is the default.
- A run that goes `--stall-timeout=<minutes>` (5) without recording a reference, asking for an
  instruction or changing what it waits on stops with `stalled: no progress …` naming the wait. A
  wait with no deadline of its own used to leave the runner polling a page that would never answer,
  at 0% CPU. A stall is handled like a drifted stylesheet: the Builder is reloaded and the item
  resumes. A reload that doesn't bring the Builder back within 2 minutes ends the run, with the
  result written, instead of waiting for it.
- `--unattended` runs with nobody at the Builder: it leaves out the references that need a person
  (a fixture-specific interaction without steps in `interactions.ts`), lists them in
  `test-results/capture/needs-a-person.txt`, and gives up on an item that keeps failing instead of
  stopping the run. It doesn't reload the Builder after the last give-up, when nothing is left to
  capture. At the end it prints, and writes to `test-results/capture/gave-up-<session>.txt`, the
  give-ups grouped by cause with a count each: needs a person at the Builder, needs a workspace
  file (below), missing arrow or scroller, timeout, previous payload (the Builder kept an earlier
  payload), payload not drawn and server failure (next two points), preview never settled, stalled, and other, so the
  counts add up. The session keeps them (`capture-gave-up.json` next to
  the profile) until an import, and a later run drops one once its item is captured. Everything
  else is checked as usual, and the run exits 1 when it gave up on anything.
- The runner leaves out a fixture the Builder can't show (`NOT_CAPTURABLE` in `src/fidelity/plan.ts`),
  in every mode. It prints each with its reason, writes them under the give-ups in
  `gave-up-<session>.txt` and in the drift report under "Left out", and doesn't exit 1 for them. A
  run of nothing else writes only the first list and exits 0. To see whether the Builder still
  can't show one, capture it by its own name (`bun run capture extra/file/remote-file.unverified`).
- A payload the Builder doesn't draw is never captured. The Builder checks each payload with
  Slack's server and keeps the previous preview when it is refused, so `capture.js` stops on the
  item with the Builder's own message ("the Builder rejected the payload: Invalid trigger url.
  (line 7)"). A payload with blocks that leaves the preview empty stops with "the Builder drew none
  of the payload's blocks"; one without blocks is meant to be empty and is captured. The runner
  gives up on such an item at once and goes on with the next, also without `--unattended`, since a
  rerun of the same payload ends the same way.
- When Slack's server itself fails on that check (an error such as `ratelimited`, an error page, a
  dropped request, a timeout), the Builder can keep the previous preview without a message. The
  item stops with "Slack's server didn't check the payload" and the reason, and the runner reloads
  the Builder and tries it again, `--retries` times, before it gives up on the item and goes on. When
  that happens to three fixtures in a row, with no capture or other stop in between, the run stops: wait,
  then run the same command again. With `--unattended` it goes on, trying each item once until one
  is captured.
- `tools/visual/capture.local.json` (ignored by git) maps placeholders in the payloads to what the
  Builder should see, and is passed as `substitute` (below). A fixture with a `slack_file` carries
  the placeholder file URL (`https://files.slack.com/files-pri/T0000001-F0000001/file`), which the
  Builder can't load: it draws an empty preview or keeps the previous payload, and a capture would
  record that as Slack's rendering. So the file maps the placeholder to the link of the beagle
  sample in the owner's own direct message, the `url_private` Slack gives the file:

  ```json
  { "https://files.slack.com/files-pri/T0000001-F0000001/file": "<the file's url_private>" }
  ```

  Without that mapping the runner leaves those items out, in every mode, and gives up on each one
  as "needs a workspace file", so the run exits 1 and nothing stale is recorded. The file isn't
  shared between worktrees: each checkout that captures needs its own.

Review the diff and the comparison as after a manual capture. The manual flow below is what the
runner automates, and it still works where the runner can't go.

## Capture new references

1. `bun tools/visual/src/bundle.ts [prefix...] | pbcopy` copies the fixture payloads.
2. In Block Kit Builder (Message Preview, Desktop, the theme you start in doesn't matter), paste
   `snapshot.js` and `capture.js` into the page verbatim. The Builder's CSP blocks `eval`, so they
   can't be fetched and evaluated:

   ```js
   window.sbkSnap = /* contents of snapshot.js */;
   window.sbkCapture = /* contents of capture.js */;
   const refs = await window.sbkCapture({
     items: [{ name: "catalog/actions/datepickers@open+dark", payload: /* from bundle.ts */ }],
     snap: window.sbkSnap,
   });
   ```

   For each item, `capture.js` switches the theme and preview width the name asks for, loads the
   payload (switching the surface when needed), waits for the preview to settle, performs `@open`,
   `@confirm` or `@dialog` on the first control of the kind, waits for transitions to finish,
   snapshots, and closes what it opened. An item with `steps` (a fixture-specific interaction from
   `interactions.ts`) performs them as a probe does, and fails if steps standing in for `@open`,
   `@confirm` or `@dialog` don't open the list or dialog within `lookup` ms. When a scripted click
   doesn't open a control,
   or the interaction is fixture-specific without steps, it waits: `window.sbkCaptureWaiting` names the item. Perform it
   with a real click and set `window.sbkCaptureReady = true`. A typed-into select (`c-select_input`)
   always asks for a real click to open, then for the pointer to move away: a scripted press
   doesn't focus it, so the open field lacks its focus ring, and leaves a chosen option in the
   field where a click empties it to the placeholder. Before a held hover, and before a rest
   capture, the run blurs whatever the Builder left focused in the preview. Transitions advance
   only while the page renders frames, and a Chrome window covered by another one renders about one
   in 500ms while still reporting itself visible and focused: an open select's focus ring then
   stays at its transparent start. So right before each snapshot the run waits for the page to have
   focus and render (`window.sbkCaptureWaiting` asks for it: bring the window to the front,
   uncovered, without clicking the preview), and stops if it lost focus during one.
   Block Kit Builder keeps an element's state across payloads, by block and action id: a
   multi-select's chosen "Red" stayed in every later payload with the same ids, even one whose
   options don't have it. It keeps some blocks' own state by block id too: a plan or task card
   expanded, a container collapsed, a data table sorted or paged, a carousel or chart scrolled, an
   image or video block hidden (`plan@mobile` was once captured expanded after `plan@expanded`). So
   `capture.js` first loads a neutral payload of the item's surface (dividers only, and not a
   payload any fixture has), which unmounts
   every element and block, before any payload with interactive elements or one of those blocks
   (an image element, a section's accessory or a context's, has no state and doesn't count), and
   before a run's first payload when the page already holds it, and
   after loading waits for the item to replace the divider (the Builder updates its URL before its
   preview, and has kept the divider for seconds) and checks what the preview shows against what
   the payload sets: multi-select chips, text input values, checked boxes and radios. A difference is retried once through the neutral
   payload; then the run stops: reload the Builder and resume. A rest capture also starts from no
   hover: when the pointer rests on the preview (left there by the item before), it asks for the
   pointer to move away first, so the Builder's block chrome and a control's hover don't get in. So
   does every other capture whose name holds no hover: a click leaves the pointer where it clicked,
   where a confirm dialog's button can open under it. A probe asks for it before its first
   observation, which would otherwise record the tooltip of a control the item before hovered
   (`catalog/container/with-image@menu-hide`), and its snapshot keeps the pointer only
   after a hover step. Every capture starts with no list open, or a probe's first
   click would close the list instead of opening it: a select list or menu an earlier item left
   open is closed with Escape, a scripted one and then a real key, and when it stays open the run
   stops with "a list an earlier item opened is still open; reload the Builder and resume", which `bun run capture`
   does by itself. Nor does a rest or hover capture start with an earlier item's keyboard focus
   marked: Slack keeps its `--focus-visible` class on a link or button after the focus leaves,
   across payloads, so the run stops with "the
   preview still marks an earlier item's keyboard focus", and the reload clears it. The page also
   remembers a message a hovered citation looked up and didn't find, and draws the citation gray with
   a trash can from then on: any item that starts with one stops the run for the same reload. What was
   captured is kept: besides `window.sbkCaptureOutput`, each reference, payload and behavior
   recording is written to the page's IndexedDB (database `sbk-capture`, store `records`, one
   record each) as it's recorded, and the item's writes are awaited before the next item starts.
   The first call after a reload picks it all up again; in a fresh tab, `await sbkCapture({ items: [] })` (or `sbkCaptureRestore()` once
   capture.js has been called) restores it, and `sbkCaptureJson()` returns it. A failed write sets
   `window.sbkCapturePersistError` and is logged in the console: check it during a long run.
   `sbkCaptureReset()` clears both copies.
   `references:check` fails on a reference that shows chips or input values its payload doesn't set
   (`stale.ts` `foreignState`), for the rest state and the generic states (`@open`, `@confirm`,
   `@dialog`, held input, `@scrolled-end`); a section accessory's multi-select counts its choices on a
   button and shows no chips.

A multi-select that shows chips didn't open its list in the Builder, not on a scripted press, a
click or ArrowDown. `@open` on one asks for a click past the chips (at the field's empty end), then
a typed letter, and stops after 30 seconds (`chipTimeout`) with a message to capture its `@open`
from a payload without initial options.

Each reference needs the preview at a fixed width: a message and App Home 512px, a modal 520px,
400px in Mobile, and an attachment the full width the Builder gives it (660px, where its card stops
growing; an image in a narrower attachment is cut off). A fixture in `fixtures/extra/wide/` gets that
full width too, for a message or App Home: put one there when a block has a widest size that a 512px
message has no room for (a carousel's 460px). Use a 1440px window. `capture.js` moves the divider
between the Builder's panes for each item, to the middle or all the way for the full width, and stops
when the preview has another width.
Keep the Builder tab visible: macOS pauses a hidden tab and the preview never settles. When the
run is done, switch the Builder back to light.
Paste the scripts into a freshly loaded Builder. Late in a long session the Builder can load a
stylesheet that repeats rules it already has, which reorders the cascade (it once shifted every
datetime picker 8px). `capture.js` inventories the page's stylesheets on its first call and
keeps every rule a later sheet repeats as a suspect. A repeat only matters where it changes a
style, and rendering a chart on a fresh load brings a sheet that repeats hundreds of the message
chrome's rules, so before and after each snapshot (also for `+full`) the suspects that match an
element in the preview or an open layer are taken out for a moment, and the properties they set
are read on those elements without them and with them, transitions off. The capture stops only
where a value differs, naming the first changes (`selector { property: fresh -> now }`), and
keeps stopping until the Builder is reloaded: reload, paste the scripts again and resume from
the item it names. A repeated rule for a pseudo-element (`::before`) isn't checked.
A fixture that needs a real workspace file (`slack_file`) carries the placeholder file URL
(`https://files.slack.com/files-pri/T0000001-F0000001/file`). Map it to the file's link in
`tools/visual/capture.local.json` (`{ "<placeholder>": "<link>" }`, ignored by git) and pass
that object as `substitute`: only the Builder sees the link, and `import.ts` redacts it again.
A landscape file has a placeholder of its own (`…/T0000001-F0000002/file`), for the dinner table
sample (`fixtures/assets/samples/dinner-table.b8f41094.jpg`), mapped and served the same way; a
capture recognizes it by that file name (`SLACK_FILE_SAMPLES` in `redact.ts`).
The other file is the beagle sample (`fixtures/assets/samples/beagle.e3711bc4.jpg`), uploaded to the
owner's own direct message, and the comparison serves that sample for the placeholder
to both sides.

3. Copy the resulting `refs` JSON and write it to `fixtures/` with
   `pbpaste | bun tools/visual/src/import.ts`, or pass `download: "<session>"` and import the file
   the Builder saves: `bun tools/visual/src/import.ts ~/Downloads/block-kit-refs-<session>.json`. The
   file holds everything the run recorded (`{ references, actions, behaviour }`, also on
   `window.sbkCaptureOutput`); a run that stops on an error saves what it has as
   `block-kit-refs-<session>-partial.json`.

### Captures that need real input

Hover, keyboard focus and probe steps need input a script can't fake. Start the run without
awaiting it, paste `observe.js` too for probes, and follow `window.sbkCaptureWaiting`:

```js
window.sbkSnap = /* snapshot.js */;
window.sbkCapture = /* capture.js */;
window.sbkObserve = /* observe.js */;
window.sbkCapture({ items, snap: window.sbkSnap, observe: window.sbkObserve, download: "s1" });
```

`sbkCaptureWaiting` is an instruction while the run waits, `undefined` otherwise:

| `do`        | What to do                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------- |
| `hover`     | Move the pointer to `x`, `y` (viewport CSS pixels; `box` is the control) and leave it there |
| `move-away` | Move the pointer off the preview                                                            |
| `key`       | Press `key` once (`Tab` for focus: anywhere, the run focuses the control itself afterwards) |
| `click`     | Click at `x`, `y`                                                                           |
| `press`     | Move the pointer to `x`, `y` and hold the mouse button down                                 |
| `release`   | Move the pointer off the preview, then let the button go                                    |
| `type`      | Type `text` into what has focus                                                             |

The run sees the input take effect (the control matches `:hover` or `:focus-visible`, a trusted
click or key press arrives) and continues by itself; no flag to set. It checks a held state still
holds after the snapshot and stops with an error when it doesn't. A pressed state (`:active`) is held
by a probe's `press` step (below); a rest capture records it as state styles. `real: false` dispatches scripted events
for clicks, keys and typing instead (a quick run; React's handlers see them, the browser's default
actions don't).

`x`, `y` is the middle of the control, or of its widest line when a link wraps and the middle of the
box around its lines lies on none of them.

A hover counts only once the pointer moves onto the control after the instruction appears (a
pointer resting there from an earlier item doesn't), and on the control or any wrapper drawing the
same box (a time picker's value is an overlay beside its input). A click counts when the press went
through the control (as it was when pressed: a feedback button swaps its icon on the press), a
wrapper drawing its box or the select or picker field around it (a time picker's overlay and
chevron, a date picker's calendar button), or landed inside the instruction's `box` whatever was on
top there: an open menu's overlay that takes the click is Slack's behavior, and the probe records
it. A click on a control the run had to scroll into view waits until a click at its center would
reach it: Slack's lists stop taking the pointer for a moment after they scroll, and a click on an
option just scrolled to went to the list instead (the signed-in member is the tenth option in the
first conversations list after the Builder loads, and the first afterwards). A `key` step waits
until the preview and its open layers have stopped changing for 300ms (or the settle time, if
shorter): Slack redraws a multi-select's list for a moment after a pick, and an Escape pressed
meanwhile leaves it open. A `type` step counts once the field reads the text or the
keys were typed, so typing that closes a list half way (a space picks the highlighted option in
Slack's static select) doesn't stall the run. A control that renders a moment after the preview
settles (a contact card) gets `lookup` ms (5000) to appear before a step that addresses it fails.
The preview only counts as settled once no contact card still shows its member placeholder
(`member_name__missing`), which Slack shows while it looks the member up and which can outlast the
settle time. The Builder also keeps an image hidden from one payload to the next, the neutral
payload included, and no payload hides an image, so an image that loads hidden is shown again
before the item goes on. Slack highlights a code block with Shiki, which gives up on a line after
20ms, so the first render after the Builder loads a grammar can end slow lines early; a payload
that shows one is rendered again, and the capture takes that render. Every wait is bounded: an
instruction not done within `timeout` (120 s) fails the item, and a preview that doesn't settle
within 60 s fails it with what it last saw. Every wait leaves out the time the tab was hidden,
counted from `visibilitychange`, since a hidden tab's timers barely run. A tall payload gives the
preview pane a scrollbar that takes 8px off the message; it's hidden from the start of an item until
the run ends, so the message keeps its full width and a tooltip or menu is placed at that width. It's
hidden again before each snapshot, for a pane the Builder replaced in the meantime.

A driver can wait for the next instruction instead of polling:
`await sbkAwaitInstruction(prevSeq, timeoutMs, scale)` resolves with `{ seq, instruction, screen }`
(the instruction's `x`, `y` and `box` times `scale`, for screenshot coordinates such as 1412/1440),
with `{ done: true, error }` once the run finished, or `{ timeout: true }`. Pass the `seq` it
returned as `prevSeq` next time; every instruction carries its `seq` too (`key` stays the key to
press). A plain-string instruction arrives as `{ do: "manual", name }`.

`capture.js` also reads Block Kit Builder's Actions Preview for every probe step, `@submit-errors`
and fixture-specific interaction, and records a new payload under the interaction. Actions Preview
is a tab next to Payload in the right pane (`role="tab"`, matched by its text) that must be selected
to show; it holds one CodeMirror with only the latest payload (`{}` before the first), updated a
moment after the interaction. The run selects it before the first step (and gives the focus back),
selects Payload again before loading the next payload, and polls for a change for up to 2 seconds.
Actions Preview keeps showing the last payload until the next one, and one can land late, so each
item first waits for the preview to stop changing and takes that as its baseline: a payload
counts only when it differs from the text before its step and from that baseline, never the
previous item's.
Held states (hover, focus) and `@open`, `@confirm` and `@dialog` never switch tabs. `actions`, a
function returning the preview's text, replaces the reader.

A runner that calls `sbkCapture` once per item gets everything kept across the calls in
`window.sbkCaptureOutput` (`window.sbkCaptureReset()` starts over; the old `reset: true` option
refuses, so a runner can't drop its output by passing it on every call), and `window.sbkCaptureJson()` returns it as
pure-ASCII JSON to copy through the clipboard (`navigator.clipboard.writeText(sbkCaptureJson())`,
then `pbpaste | bun tools/visual/src/import.ts`). A hidden tab pauses the waits' timeouts as it
pauses the preview.

Nothing the run clicks may navigate: in the Builder a button or link with a `url` opens a new tab.
During a run `window.open` does nothing and a click on a link in the preview or a layer has its
default prevented; the link's handlers still run, so Actions Preview still gets its payload. A
probe step that clicks a button the payload gives a `url` stops the run unless `allowUrls: true`:
holding `window.open` off only works where the scripts run in the page's own world.

## The Builder workspace stays out of git

A capture shows whatever the Builder's workspace holds: an opened users, conversations or channels
select lists its real members (names, avatars, user IDs) and channels, and every snapshot records
the workspace's team ID and name. `import.ts` and `renormalize.ts` replace them through
`normalize.ts` with stable placeholders (`redact.ts`): members become "User One", "User Two"…,
channels "channel-one"…, the workspace "Workspace", avatars a gray pixel, profile links `#`, Slack
files (`files.slack.com`, `slack-files.com` and permalink URLs, also URL-encoded inside a proxy's
`url=`) `https://files.slack.com/files-pri/T0000001-F0000001/file`, the workspace's own subdomain
`workspace.slack.com`, and Slack IDs (`T0…`, `U0…`, `C0…`, `F0…`) short placeholders such as
`U0000001`. IDs the fixture's own payload uses
(`U0123456789`) are kept. Slack marks all of these up, so no list of real names is needed; a name
that only appears as plain text goes in `tools/visual/redact.local.json`
(`{ "Real name": "Placeholder" }`), which is ignored by git. The snapshot froze each name's element
at the real name's width, so redaction also releases the width, `flex-basis`, `max-width` and
`min-width` on a placeholder's own element and on a wrapper holding only it; the placeholder lays
out at its own width, and whatever follows it (a presence dot) moves with it. In a select the
measured sizes of every box around the name are released up to the box sized to fit it: a member's
primary content, a channel's entity text, the field's value showing a picked member or channel,
which clips what overflows it, or a multi-select's token, whose remove cross follows the name.
`compare.ts` releases them on every reference it reads too, so a reference redacted before a box was
added here is drawn right without a recapture.

The Builder lists members and channels by the workspace's recent activity, so the order of an
open list, and which of its channels are private, differ between capture sessions. Redaction
numbers them by their Slack ID rather than by where they appear: the signed-in member is
"User One", the rest follow in the order of their IDs, and `import.ts` reads the IDs from every
reference of the capture first, so a picked token without an ID, or a list showing only some of
them, gets the same placeholder as the open list. The IDs are only held in memory while
importing. So a number depends on who else the capture shows: the member the probes find with
"slackbot" is "User One" in a capture of only that list and "User Five" in a full run. A replay of a
list that shows one member takes the name from the reference (`searchShownMember` in
`src/states.ts`). References captured before this numbered members as they appeared, and nothing in them
says who is who any more, so they keep their numbering until they are captured again. The comparison
reads both from the reference's open list (`directoryOrder.ts`) and passes them to the render page
as `&directory=User One,channel-one:private,…`, which lists its placeholder directory the same
way. A `@pick` reference shows the picked value, not the list, so it takes the list from the
fixture's `@open` reference when the two were captured within a day of each other
(`sameCaptureRun.ts`); one captured in another run may list the workspace differently.

`references:check` fails on a reference that still contains a member, channel or workspace name,
an avatar URL, a profile link, a file URL, the workspace's subdomain, or a Slack ID its fixture
doesn't use.

## Elements in every context

`fixtures/contexts/<element>/<context>.json` holds each interactive element in every place Slack
allows it: `actions` (an actions block in a message), `accessory` (a section's accessory),
`modal-input` (an input block in a modal) and `home` (an actions block on App Home). They're
generated from `contexts.ts`, which lists the elements and where Slack allows each, from Slack's
Block Kit reference; `bun tools/visual/src/contexts.ts` rewrites them, and `contexts.test.ts` fails
when they drift. They're captured and compared like any other fixture. The generator only writes
and deletes the fixture JSON; delete the references and the lock file of a fixture it removed.
Block Kit Builder refuses a multi-select in an `actions` block (in a message and on App Home) and a
datetime picker as a section accessory, and keeps showing the previous payload, so those pairings
are left out.

## Coverage

`bun run coverage:visual` prints how far the references go: for every fixture, which of the states
it should be compared in have a reference (light, `+mobile`, `+dark`, `+mobile+dark`, `@open`,
`@confirm` or `@dialog` in both themes where its controls have them; `@mobile+full` and `@scrolled-end+mobile` for a message with a chart
or a table, `@full` for such a modal or App Home), and which interactive fixtures have a
payload recording. Real-input states are counted on their own (`@hover-<kind>-1` and
`@focus-<kind>-1` for the first control of each kind), as are behavior probes without a
recording. CI adds it to the `check` job's summary; it reports and doesn't fail yet.

Some parts of a payload have no reference that shows them as Slack draws them for real content,
because Block Kit Builder doesn't show that (seen on 24 and 25 December 2026). A new fixture for one of these adds nothing:

- **`auth_provider`:** `connected_identity` and `connected_context` are drawn nowhere for a
  connected account.
- **`overflow`:** an option's description.
- **`condition`:** the branches other than the one the Builder picks.
- **`contact_card`:** a made-up member shows "This content could not be displayed." Slack draws the
  card of Slackbot with its link marked as focused by the keyboard, also after a reload, which
  `capture.js` refuses.
- **Rich text mentions** of a canvas, a file, a list record, a workflow, a Salesforce field or a
  message: only a stand-in text, such as "Private canvas", "Hidden file" or "Deleted workflow". An
  unknown user, user group or team is drawn as nothing, and so is a `canvas_message_unfurl`.
- **The four fixtures in `NOT_CAPTURABLE`** (`src/fidelity/plan.ts`), each with its reason.

`snapshot.js` inlines each element's computed styles, with a few corrections so the frozen copy
lays out like the live page:

- **Widths are all frozen,** rounded up to the next 1/64px layout unit. A width serializes to six
  significant digits ("100.062px" for 100.0625), and a label sized to its text would wrap a hair
  short. Leaving content-sized widths to the replay is worse: it changes what the boxes beside them
  shrink and grow to, so a checkbox label's text lost 4px and wrapped. A width that ends on half a
  layout unit, on a screen with two device pixels to a CSS pixel, is also kept exact in
  `data-sbk-width`. References from before December 2026 don't have it and need no recapture.
- **A flex item in a row is pinned** to its frozen width (`flex: 0 0 <width>`), so the rounded-up
  row can't squeeze a tight item and an item with its own `flex-basis` doesn't ignore its width.
- **A wrapping flex row gets one more layout unit per item.** Chrome sizes such a row from its items'
  unsnapped widths, so live it can be a unit narrower than its snapped items and still hold them on
  one line; frozen, Slack's third action button dropped to a second line.
- **Heights are frozen, except where a set height would stop margins collapsing:** a block in
  normal flow, at `auto` (read through CSS Typed OM), whose first or last child's margin collapses
  through it. Leaving every `auto` height out is wrong elsewhere: Slack's checkbox wrapper, a flex
  item, was 14px live and replayed 20px tall around its 14px box and 3px margins.
- **A radio or checkbox keeps the state on screen.** A click checks one without setting its
  `checked` attribute, so the snapshot writes the attribute from the `checked` property; without
  it, `radio-buttons@pick` drew the picked radio empty.
- **The message time isn't pinned:** the capture writes `12:00 PM` over the time on screen, which
  would otherwise wrap in the narrower time's width.
- **The Builder's drag wrapper isn't in the motion:** its selection-highlight transition is the
  Builder's, not Slack's.
- **Grid track lists keep their authored form** (`auto auto`): the resolved list also contains the
  implicit rows, which would push an item placed after the grid one row down.
- **Tag defaults are read at the element's font size.** A style equal to its tag's default is left
  out, but many defaults are em-based: an `<hr>`'s 8px margin matched the default at the probe's
  16px and replayed as 7.5px at Slack's 15px.
- **Values the browser would change are written down.** Some defaults depend on what is around the
  tag: a list in a list has no margin and another marker, and a table cell sits in the middle of its
  row. The finished copy is built once more in an iframe, and an inherited value, a margin or a
  `vertical-align` that computes differently there is written down.
- **A `<b>` or `<strong>` without a weight is 700.** The browser's own rule is `bolder`, so Slack's
  700 inside a 700 title replayed as 900. A snapshot only leaves the weight out at 700, so
  `loadReference.ts` adds that rule to every reference it loads, from `REPLAY_RULES` in
  `snapshot.js`, which checks its copy against the same rule. A weight that is written down wins.
- **The root writes down what it inherits** (Slack's font), since it replays in a bare page.
- **A field's placeholder keeps its color** in a `::placeholder` rule, which an inline style can't
  set. A reference captured without it draws every placeholder in Chrome's gray,
  `rgb(117, 117, 117)`, in either theme: a little lighter than Slack's light one, `rgb(94, 93, 96)`,
  and darker than its dark one.

`src/snapshotReplay/` checks all of this without the Builder: our own rendering of every
fixture is snapshotted the way the capture loop does it, replayed, and every element must land
within 0.5px of where it was live. Its files each take a part of the fixtures, so that they run at the
same time; a test checks that together they take every fixture once. `src/snapshot.browser.ts` holds the small reproductions.

Snapshots are normalized (`normalize.ts`) so timestamps, avatars and generated ids don't produce
noise. After adding a normalize rule, run `bun tools/visual/src/renormalize.ts` to rewrite the
committed references.

## Fidelity inventory

`bun tools/visual/src/fidelity/generate.ts` goes further than the coverage report: it lists every
fact about Slack that the package has to match, and what already records each one. A fact is a
cell:

```
<component> × <state> × <theme> × <width> × <fact kind>
```

- **Components** (`src/fidelity/components.ts`): every block, element and composition object in
  Slack's Block Kit reference, the blocks Block Kit Builder's catalog adds, the surface chrome (the
  message header, a modal's frame, App Home) and the client UI the package draws like Slack's
  (tooltips, Show more, the selection dialog). Each entry says how to find it in a fixture payload,
  where the package implements it and what the Builder can't show of it.
- **States** (`src/fidelity/axes.ts`): only those a component has, from `default`, `hover`,
  `focus-visible` and `pressed` to `open`, `validation-error` and `many-items`.
- **Themes and widths:** light and dark, desktop and mobile. Only styles vary by them, and only
  components that go in a message have a mobile width.
- **Horizontal overflow:** blocks whose content can be wider than the preview (charts, tables,
  data tables, markdown, preformatted rich text) also have `full-content` (captured
  unclipped, `+full`) and `scrolled-end` (scrolled sideways to the end, `@scrolled-end`), whose
  behavior cells (does it scroll, from what minimum width) have a width too.
- **Fact kinds:** `styles`, `motion`, `behaviour` and `payload`, whose cells name the payload type
  (`block_actions`, `view_submission`…) instead of a state.

A cell is covered by a reference that shows the component in that state (the payload states, such
as an initial value, read from the fixture; `@open` only for the fixture's first control that
opens), by the motion in a reference's meta, by a payload recording of the element's action, or by
an interaction test. `src/fidelity/interactionTests.ts` maps each group of interaction tests to the
facts it asserts against Slack; the generator and `inventory.test.ts` fail when that mapping and the
test file's groups drift apart, and the test fails when the package renders a type the inventory
doesn't list.

Every uncovered cell says how Block Kit Builder could capture it: **a**, the existing flow (a
reference, a fixture-specific state, Actions Preview); **b**, a capture capability that doesn't
exist yet (real hover, focus and press, behavior probes, style facts from Slack's stylesheets,
validation probes; `src/fidelity/extensions.ts` sketches each); or **c**, not observable in the
Builder, with the reason. It also says when a fixture payload has to be written first.

It writes `test-results/fidelity/inventory.json` (every cell, with its evidence) and
`inventory.md`: totals by fact kind, state, theme, width and kind, the components Slack documents
that the package doesn't implement or no fixture shows, and the uncovered cells grouped into capture
batches, most valuable first. The output is derived from the repository, so it isn't committed. It
reports; it doesn't fail.

`--discovery <discovery.json>` adds a second discovery source: the rules of Block Kit Builder's
stylesheets, as `[{ selector, pseudo, properties, direct, media?, keyframes? }]` with property names
only (`src/fidelity/stylesheet.ts` refuses a rule that could carry a value). Each rule's classes map
to components by their BEM block (`c-select_input`, `c-menu_item`, `p-rich_text_list`…), and its
pseudo-classes, state modifiers (`--highlighted`, `--disabled`, `--loading`) and attributes name the
state, so states Slack's classes have and the docs don't mention become cells with origin
`builder-css`. A rule that styles a Block Kit class inside other client UI (a date field in a List's
row) is out of scope. The report lists the families no component maps, for review, and the
out-of-scope ones with the reason. The discovery is read from the Builder and stays out of the
repository: pass it from wherever it was saved.

It also writes `test-results/fidelity/capture-plan.json`, with a section in `inventory.md`: every
capture the harness can make that covers an uncovered cell, each as its name for `capture.js` and its
fixture path, chosen so each covers as many uncovered cells as possible. There is one session per
surface, theme and width, holding every kind of capture: plain references (which also record
their controls' state styles and scroll containers), `@open`, `@confirm`, `@dialog`, `+full`,
`@scrolled-end`, then, marked as needing real input, `@hover-<target>`, `@focus-<target>`,
`@submit-errors`, fixture-specific states and behavior probes (`<fixture>@<probe>.probe.json`,
which also record the Actions Preview payload). New captures come before recaptures of existing
references. The references `coverage:visual` expects and doesn't find are in the plan too. Cells
no fixture can show get a proposed fixture path under `fixtures/extra/fidelity/`, and cells no
capture kind reaches yet are listed with the reason. Behavior cells no probe reaches get a
proposed probe spec (`probeProposals`: hover, click and Escape on the component's first control
address, or open a layer first, or scroll a long list), to write next to the fixture and re-plan.
Nothing is written to `fixtures/`.

`test-results/fidelity/verify-plan.json` is a short session to run first: one capture of each
kind (plain, `@open`, `@scrolled-end`, `+full`, `+mobile+dark`, `@hover-…`, `@focus-…`, the two
unverified selectors, probes with a payload, `@submit-errors`, a modal submit), in the order to run,
real input last, each with what to check. Its `items` are capture.js items as they are.

`fixtures/extra/fidelity/<component>/<state>.json` holds the fixtures written for the inventory:
each exists to show that component in that state (`static-select/many-items`,
`rich-text-user/mixed`), and the inventory counts its references for that state even where the
payload heuristics can't read it. The `rich-text-*` fixtures for the elements in Slack's reference
that the package doesn't render yet (`citation`, `canvas`, `tag`…) render nothing in ours until
they're implemented; their references record what Slack shows.

`src/fidelity/limits.ts` holds Slack's documented payload limits (an option's text is at most 75
characters, a placeholder 150…). Block Kit Builder refuses a payload past one and keeps showing the
previous payload, so `limits.test.ts` checks every fixture against them before it reaches a capture
session. Each limit names the fixtures the Builder was seen to refuse, and the ones it accepted
past the limit, as evidence.

Package bugs and harness gaps noticed while gathering facts go in `src/fidelity/findings.ts` and
show in `inventory.md` under "Findings (to fix later)": every fact is gathered before anything is
fixed. One with the status `kept` is a difference we want, with the reason.

A disabled state applies to what Block Kit can disable: an interactive element (`disabled: true`), a
modal's submit (`submit_disabled`) and a chart menu's Copy as image. For anything else it's not
applicable and left out of the totals.

`+mobile+dark` cells are captured like any other reference: the Builder's theme toggle and its
Desktop/Mobile select are independent. They keep a `verify` flag until the first such capture
confirms the Mobile preview follows the dark theme.

When Block Kit Builder refuses a payload it draws something else, and the snapshot still records
the refused payload, so the lock can't tell. `references:check` catches that from three sides
(`stale.ts`): text another fixture writes and this one's doesn't (`foreignText`), none of the
payload's own sentences (`missingText`), and a block the payload never names (`foreignBlocks`). The
Builder labels every block it draws (`Rich Text block, position 1 of 2`, `Input with static_select
block, …`); a block whose type appears nowhere in the payload, a condition's branches included,
can only be the Builder's own. A refused `workflow_button` left a lone divider, and its two-word
labels gave `missingText` no sentence to miss. Leave such a fixture out of captures
(`NOT_CAPTURABLE` in `src/fidelity/plan.ts`) rather than keep its reference.

## Checking references against today's Builder

`references:check` proves a reference still shows its fixture's payload, not that Slack still
renders it that way. Slack changes the Builder without notice, so regularly, for example weekly, a
maintainer checks every reference against what it renders today. `bun run capture --all
--unattended`, with the playground running, does steps 1 to 3 by itself, pixel check included,
and its `--import` does step 4 for what moves pixels ([Capture automatically](#capture-automatically)); by hand:

1. `bun tools/visual/src/bundle.ts | pbcopy` bundles every fixture (or pass prefixes for a part).
2. Capture them in the Builder as in [Capture new references](#capture-new-references), with the
   names `fixtures/` has and `download: "<session>"`.
3. `bun tools/visual/src/drift.ts ~/Downloads/block-kit-refs-<session>.json --report=drift.md`
   (or `bun run drift` from `tools/visual`, or the file piped to stdin). It normalizes and redacts
   each reference exactly as `import.ts` does, writes nothing to `fixtures/`, and reports each one
   as unchanged, `drifted` (with how many nodes differ, the first difference, such as
   `<div.p-bkb_preview__content> style padding-top: 8px -> 10px`, the font families and weights
   gained or lost, and the meta measurements that moved), `new` (nothing committed under that
   name), or captured from another payload than the lock records: a fixture change or an old
   bundle, not Builder drift. Committed references the capture left out are listed too;
   `--prefix=<prefix>` limits that list to what was bundled. It exits 1 when anything drifted or
   was captured from another payload; `--exit-zero` always exits 0. `--report` writes the list as
   Markdown, ready to be an issue's body; it holds only redacted HTML, but read it before posting.

   It compares what can change pixels ([`src/rendering.ts`](src/rendering.ts)) and leaves out what
   changes from one capture to the next without moving one: the capture time, generated ids
   (React's `_r_<n>_`, UUIDs, counters such as `sk-tooltip-20`, `time-picker-1` and echarts'
   `zr0-c0` in ids and in what points at them, echarts' instance id), the Builder's hashed marker
   attributes (`data-y1a="true"`), attribute and class order, font file names (only the set of
   families and weights counts: compare.ts gives every reference the same pooled faces) and
   `data-ref` numbers (a ref counts as its target's name, or its element and occurrence, so one
   element more or less doesn't renumber the rest). A reference that differs
   only in those counts as unchanged, so the capture runner's `--import` leaves it with its
   committed markup and capture day.

   `--pixels` goes on to the pixels, with the playground running: it renders ours against the
   committed and the captured reference of everything that drifted (and of the `@open` reference
   each drifted `@pick` reads its list from), with compare.ts `--references`. It keeps as
   `drifted` only the references whose mismatch moves more than 0.1 point either way, that gain a
   text-run finding, or that fail to render on either side. The rest are drifted in markup only:
   counted on stdout and listed in `--report`, and the exit code leaves them out. It renders both
   sides at once, in a browser each, in slices of 200. A slice gets a second try when compare.ts
   fails or records a reference it couldn't render, as it does when the browser or the playground
   goes away. A reference that still can't be compared stays drifted, and drift.ts says so and
   exits 2, also with `--exit-zero`. A TERM sent to drift.ts alone stops the compare.ts runs it
   started too. It writes the references and both comparisons under `--work=<dir>`
   (`test-results/drift/`), in `committed/` and `captured/`, never in `fixtures/`; `--base`
   points it at another playground. The capture runner's own drift check is this one: `bun run
   capture` runs it after every capture, and its `--import` takes only what it keeps as drifted.

   <a id="dates-in-a-payload"></a>A payload with a date can have another text in every capture, so
   its markup drifts by itself. `--pixels` draws ours at the time of each side's own capture, and
   the two dates then differ from ours no more than before: such a reference is listed as drifted
   in markup only, and never imported for its date alone. Anything else Slack changed in it still
   moves a comparison, and so does a date Slack writes in a new way. A fixture needs no mark for
   this: `readsClock` in `clock.ts` finds the dates in its payload. Without `--pixels`, and with the
   runner's `--markup-only`, it does count as drifted.

4. Recapture the drifted references through the normal flow (bundle and capture just those, then
   `import.ts`), so the unchanged ones keep their capture dates; review the diff and the
   comparison, and open a pull request.
5. When the drift is a change Slack made, rather than a capture fault or something the package
   always got wrong, add an entry to
   [`apps/docs/data/slack-changes.ts`](../../apps/docs/data/slack-changes.ts) in the pull request
   that follows it. Its header says how; the entries are published at
   [docs.block-kit.dev/slack-changes](https://docs.block-kit.dev/slack-changes) with an RSS feed.

## Render diff

`src/render/` renders fixtures with a build of the library and compares two builds, so a pull
request shows how it changes what users see. Unlike `compare`, it needs no playground: it bundles
the library's source into a page it serves to its own Chromium. That page loads anew for every
render, so nothing a fixture leaves behind (focus, an open menu, a timer, the theme, something in
the browser's storage) reaches the next one, and in the same browser tab, where Chromium keeps the
10 MB script compiled. If that page ever gets its script or stylesheet damaged, the run fails rather
than report changes that aren't there.

A fixture that crashes its page, or keeps it busy for a minute, is listed as failed and the next one
gets a new page. That includes a page that breaks right after its screenshot; the fixture is then
compared as well.

```bash
git worktree add --detach ../block-kit-main origin/main
(cd ../block-kit-main && bun install)
bun run --cwd tools/visual render:diff --base=../block-kit-main/packages/block-kit [prefix...]
```

Every fixture renders in light and dark with both builds, four at a time. When both bundle to the
same page, as on a pull request that leaves the library and its dependencies alone, one build
renders and nothing counts as changed; that still finds the fixtures that fail. Only the renders
that differ are written to `test-results/render-diff/` as
`<fixture>.<theme>.{before,after,diff}.png`, listed in `manifest.json`. The diff aligns rows first,
the way a text diff aligns lines, so content that only moved doesn't count as changed.

The fixtures, React and the fonts come from the checkout that runs the tool, for both builds, so a
pull request that only changes a font file shows no changes here.

Renders are deterministic: the message time, time zone and locale are pinned, the fonts are
embedded, and a fixture's images are replaced by striped placeholders of the same size. The real
images never show, because renders end up public; only their size is read. Emoji are the exception:
the library draws them from a fixed, version-pinned set, so a payload can't choose what they show.

`bun run --cwd tools/visual test:browser` runs the tests that need a browser, including the
interaction tests below (`bunx playwright install chromium firefox webkit`); `bun run test` runs the
rest. It runs the test files in four processes at once (`bun test --parallel=4`, a process per
core of a CI runner), each taking the next file when it's done with one. Every file gets fresh
globals, modules and environment variables, so it can't count on another's leftovers, nor on a fixed
port. Any `*.browser.ts` file in `src` or a folder in it is picked up; `browserTests.test.ts` fails
when one sits deeper than that. In CI they run in the `Browser tests` jobs, one per engine, next to
the `render-diff` job rather than before it; none of them is a required check.

## Interaction styles

jsdom doesn't load the stylesheet, so the package's unit tests can't see how a control looks while
it's hovered, pressed, focused or animating. The tests in `src/interaction/*.browser.ts`, a file per
component, check that in Chromium, Firefox and WebKit: `src/interaction/harness.ts` bundles the library's source like the
render diff does, draws a payload in a blank page, and drives it with a real pointer and keyboard.
Each case asserts a computed style or a painted pixel against Slack's value, such as the gray of a
pressed select, the red focus ring of an invalid input or the 80ms curve of a button. It also
covers rendering no reference can show, such as a non-square card icon, which Slack's sample payloads
don't have.

- A new file wraps its tests in `inEachEngine` (`src/interaction/helpers.ts`), which gives each engine
  a browser and closes its pages after every test. A new top-level group is also listed in
  `src/fidelity/interactionTests.ts`; a check fails until it is.
- `browserTests.test.ts` fails when two files hold a test with the same full name, or when
  `interaction.browser.ts` is back, the one file these tests were split from: a merge can restore it,
  and then every test runs twice. Move what the merge added to the component's file and delete it.
- The chart menu test checks the arrow and line in Download chart data. The redrawn icon drawings
  tests check each of our drawings in `icons/index.tsx` where a component shows it: its size, its
  shapes in the 20-unit box, its edges and stroke widths, and that it paints in the text color.
  Download table uses the chart's arrow.
- Styles are read once transitions finish (`settle`); looping animations such as a status spinner
  are left running.
- Keyboard focus comes from pressing Tab, so `:focus-visible` matches as it would for a user.
  WebKit, like Safari by default, skips links on Tab, so the harness presses Option+Tab there.
- Where engines legitimately differ, the case says so. Chromium and Firefox snap a border narrower
  than 2px to whole CSS pixels at any scale, so only WebKit on a 2x screen (Safari on a Retina
  display) paints a checkbox's 1.5px border; the declared width is checked in every engine.

`SBK_ENGINES=firefox,webkit` runs only those engines (`bun run test:interaction` runs these
files alone, or `bun test ./src/interaction/table.browser.ts` one of them). CI runs each engine in its own `Browser tests (<engine>)` job, in the Playwright image that
has all three browsers: Chromium runs every browser test, Firefox and WebKit only these.

## Narrow screens

The references show Slack in the Builder's previews, 400px wide at the least. `narrowScreens.browser.ts`
draws every fixture in windows of 320px and 768px and fails on what can't be reached there: content or
a control past the window's edge, content cut off by a box that doesn't scroll, and a page, message or
dialog that scrolls sideways itself. A table, a chart and a code block may, in their own scroller. At
320px it also opens every collapsed part, and, for each element in each of its blocks and a few
others, the list, menu, calendar or dialog behind each control. It says nothing about looks. It runs
with the other browser tests in Chromium and takes about 25 seconds in CI.

`KNOWN_CUTS` in `src/narrowScreens.ts` holds what is cut off on purpose, each with its reason and where
it's recorded: mostly what Slack cuts off too. The test also fails on an entry that nothing needs any
more. Text that ends in an ellipsis doesn't count.

## Behaviour probes

A probe records what Slack does when a control is driven: where focus goes, what opens and closes,
which option is highlighted, how far a list scrolls. It's `fixtures/<fixture>@<probe>.probe.json`,
next to its fixture, written like a fixture payload (`src/probes.ts`):

```json
{ "steps": [{ "click": "field-1" }, { "key": "ArrowDown" }, { "key": "Enter" }] }
```

A step is `{ "click": <target> }`, `{ "hover": <target> }`, `{ "press": <target> }` (the mouse button
held down on it through the `snapshot` step that must follow, then released off the control, so
nothing is clicked), `{ "key": "Shift+Tab" }` (Playwright's key names), `{ "type": "text" }`, `{ "wait": 300 }`, `{ "scroll": "scroller-1", "left": "end" }`
(pixels or `"end"`, `left` and/or `top`, scripted on both sides since a scroll needs no trusted
input), `{ "wheel": 280 }` (the wheel turned that many pixels down where the pointer rests),
`{ "leave": true }` (the pointer moved off the preview and off an open list, which stays open) or
`{ "snapshot": "<label>" }`; a target is a control address or
`{ "role": "option", "name": "Bravo" }` for something in an open layer. `chip-1` is the
first chip in the message, or in the open selection dialog where the message shows none. `"snapshot": true` also
captures a reference after the last step, named after the probe, and a `snapshot` step captures
one at that point, named `<fixture>@<label>` with the item's theme and width; a hover right before
either is held through it. That's how a state that takes more than one interaction becomes a
reference: open a list, hover its second option, snapshot (`@open-hover-green`); compare.ts replays
the steps before it. On our side a step's pointer reaches the block before its target, so a
chart's or an image's More actions button, which only shows while its block is hovered, can be
clicked as it is in Slack. A chart's "View as table" opens a fullscreen modal sized by the window:
its snapshot records the Builder's window (`window`), and compare.ts draws ours in a page that
size. A step in the name (`@open-field-1+hover-option-2`) would have needed a second
interaction grammar in names.ts, compare.ts, import.ts and the inventory, and still couldn't say
"after typing" or "after two arrow presses"; a probe already says all of that, so the label only
names the result.

A key step only works while the Builder's own page has the focus. A click on a video's play button
moves it into the embedded player, which takes every key after that: the step waits for a key press
the page never sees and times out, so end such a probe with the click.

A probe item named in another theme or width (`<fixture>@<probe>+dark`, `+mobile`), or with
`snapshotOnly: true`, only takes its snapshots, in that theme and width: behavior and payloads
don't depend on them, so they're recorded once, from the light desktop run. Every snapshot's meta
records the control that had focus and whether it was drawn as keyboard focus (`focus: { target,
visible }`), so a probe that reaches an option or a dialog button with the keyboard
(`{ "key": "ArrowDown" }`, `{ "key": "Tab" }`) shows what it focused. A list driven by
`aria-activedescendant` keeps focus on its field while the arrow keys move the highlight; the
highlighted option is recorded too (`focus.active`). Block Kit Builder doesn't validate a
modal, so a probe that fills a field wrongly and submits records what's sent, not error styles.

`"holdActions": true` holds the Builder's `blocks.actionsPreview` requests from the probe's first
step until it's done, snapshot included, then sends them. The Builder shows the spinner an action
gets while the app answers (`p-action_block__icons`, `p-section_block__icons`) only while that
request is in flight, about 130ms, too briefly to observe or snapshot. Holding it keeps the spinner
up, as a slow app would; Actions Preview doesn't change meanwhile, so those steps record no payload.
Ours replays it, and compare.ts renders its references, on a render page whose actions never finish
(`?hold`). `interactive/update-message@click-button-1` and `contexts/button/accessory@click-button-1`
use it.

`bun tools/visual/src/bundle.ts` lists the probes ready to pass as capture items. In the Builder,
`capture.js` performs each step with real input (above) and records what `observe.js` sees before
the first step and after each: the focused element (its address, role, accessible name, and whether
it's in the preview, a layer or elsewhere), the open layers (popover or dialog, role, scroll
offset), the highlighted option, a tooltip that's showing, whether anything is loading
(`aria-busy`, a spinner), and the states controls report (expanded, checked, value, pressed,
current page, selected, disabled, a column's sort, a Show more toggle's label). A recording counts
for the fidelity inventory's behavior cells (`src/fidelity/captures.ts`): hover when a step hovers
(a tooltip with `{ "wait": … }` steps around it shows its delay), pressed when one clicks or presses, open,
selected, loading, many items (a list that scrolled) and toggled (a control whose state changed)
when the observations show them. A `view_submission` counts as `selected` only for a control type
with a nonempty selection in `view.state.values`. A submitted option also counts for `option`
when the probe observed it. Names that
show a workspace member or channel are recorded as `<member>` or `<channel>`. `import.ts` writes
`fixtures/<fixture>@<probe>.behaviour.json`, maintainer-owned like the payload recordings, and the
last Actions Preview payload the probe produced to `<fixture>@<probe>.actions.json`.
`@submit-errors` records only the state after the press, including focus and whether a
`view_submission` went through. Replay compares that observation with our state after the click.

With the playground running, `bun tools/visual/src/probes.ts [prefix...] [--check]` replays every
recording on our rendering with Playwright's real pointer and keyboard, observes it with the same
`observe.js`, and lists each difference
(`after step 2 (key ArrowDown): activeOption: Slack "Bravo", ours "Alpha"`).

CI's `Recorded behavior` job runs it with `--check` over all recordings. That leaves out the
differences explained in `src/knownBehavior.ts`, each with its reason, and fails on:

- any other difference: ours no longer does what Slack did, or never did. Fix ours, or explain the
  difference with an entry that names its recordings.
- an entry that nothing needs any more: remove it. One marked `until` a pull request is only
  reported; remove it once that has merged, so the difference can't come back unnoticed.

## Action payloads

`fixtures/<fixture>@<interaction>.actions.json` records the `block_actions` payload Block Kit
Builder's Actions Preview showed after an interaction with the fixture: `button@click`,
`all-selects@pick-static` and so on. `packages/block-kit/src/actionPayloads.test.tsx` (part of
`bun run test`) renders the fixture, performs the same interaction and compares the payload
block-kit builds: `type`, `enterprise`, `is_enterprise_install`, `actions` and `state.values`.

- Not compared: identity, `action_ts`, the block ids Slack generates for blocks without one, and
  `container`, `message` and `channel`, which the Builder only simulates.
- Slack's `state.values` holds only what the user changed; block-kit also reports initial values
  from mount. Until that's checked against a real app, an entry Slack doesn't have is ignored while
  it still holds its initial value.
- Every remaining difference is listed in the test's `KNOWN_DIFFERENCES`. The test fails on a new
  difference and on a listed one that no longer happens, so a fix removes its entries.

`capture.js` records them during a run (above), and `import.ts` redacts them (`src/recordings.ts`)
and refuses one that still shows the workspace; `references:check` checks every recording and probe
names a fixture and shows nothing of the workspace. A recording made by a probe needs no
`INTERACTIONS` entry: the test replays the probe's steps. A `view_submission` or `view_closed` recording isn't compared until the test renders views.

To record one by hand, load the fixture in Block Kit Builder, perform the interaction, open Actions
Preview and copy the payload. Replace the identity before saving: `user` becomes
`{ "id": "U00000000", "username": "user", "name": "user", "team_id": "T00000000" }`, `team`
becomes `{ "id": "T00000000", "domain": "workspace" }`, `api_app_id`, `token`, `trigger_id`,
`response_url` and each `action_ts` become `"<field name>"`, and a block id Slack generated
becomes `"<block_id>"` (in `actions` and as the `state.values` key). Then add the interaction to
the test's `INTERACTIONS`. Recordings are maintainer-owned, like the references.

In CI, the Visual workflow's `render-diff` job runs this for every pull request the comparison
covers and uploads the result. The Visual preview workflow then checks the artifact
(`src/render/publish.ts`), uploads the renders to R2 and comments on the pull request, only when
something changed. [`docs/README.md`](../../docs/README.md#one-time-setup) covers the R2 bucket it needs.
