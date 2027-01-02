---
name: block-kit
description: Render Slack Block Kit JSON in a React app with @nkootstra/block-kit, the way Slack shows it. Use when previewing Slack messages, modals or Home tabs in React (including a Slack AI agent's plan, task_card and feedback_buttons blocks), handling their button and input actions in the browser, or setting up the package's stylesheet, fonts, theming or server rendering.
---

# Block Kit for React

`@nkootstra/block-kit` renders the Block Kit JSON a Slack app sends (messages, modals and Home tabs)
as React components that look and behave the way they do in Slack. Full docs:
https://docs.block-kit.dev. Every page has a Markdown copy at the same path plus `.md`, and
https://docs.block-kit.dev/llms.txt lists them all. The docs' MCP server at
https://docs.block-kit.dev/mcp searches them and returns any page as Markdown.

## Install

Requires React 18 or later.

```sh
npm install @nkootstra/block-kit @fontsource/roboto-mono
```

Import the stylesheet and fonts once, near the root of the app:

```tsx
import "@nkootstra/block-kit/styles.css";
import "@nkootstra/block-kit/fonts.css";
import "@fontsource/roboto-mono/400.css";
```

The stylesheet resets and styles only elements inside the package's components, so global CSS
such as Tailwind's preflight doesn't change how blocks render. `fonts.css` carries Lato 3, the text font Slack draws (Latin, Latin Extended, Vietnamese, Cyrillic, Greek and symbol subsets, under the SIL Open Font
License). Skip it if the app already serves a font named `Slack-Lato` or `Lato`.

## Render a surface

Pass the same JSON the app sends to Slack:

| Component   | Renders                                      | Takes                               |
| ----------- | -------------------------------------------- | ----------------------------------- |
| `<Message>` | A message (`chat.postMessage`)               | `blocks`, or a whole message object |
| `<Modal>`   | A modal (`views.open`)                       | A `modal` view                      |
| `<HomeTab>` | The App Home tab (`views.publish`)           | A `home` view                       |
| `<View>`    | `<Modal>` or `<HomeTab>`, picked by its type | Any view                            |

```tsx
import { BlockKitProvider, Message } from "@nkootstra/block-kit";

export function Preview() {
  return (
    <BlockKitProvider>
      <Message
        app={{ name: "Deploy Bot" }}
        blocks={[{ type: "section", text: { type: "mrkdwn", text: "*Hello* :wave:" } }]}
      />
    </BlockKitProvider>
  );
}
```

Emoji, as a `:shortcode:` or typed as a character (outside rich text, tables and options), are drawn as images from `cdn.jsdelivr.net`, or from the host `emoji.imageUrl` on the provider points
at. A Content Security Policy needs `img-src 'self' data: https://cdn.jsdelivr.net` and `font-src
'self' data:`, plus the hosts of the payload's images and, in `connect-src`, the URL of `httpTransport` or `httpResolverClient`. Workspace emoji go in `emoji.custom`, a name to image URL map as Slack's `emoji.list` returns it;
`shipit: "alias:rocket"` points at another custom or standard emoji. In a test, find one by its alt text, the shortcode. Confirm dialog titles and
buttons, container titles and text field placeholders show the shortcode as text instead.

## Handle actions

`onAction` on `<BlockKitProvider>` receives each action in the shape of one entry of a
`block_actions` payload's `actions` array, exactly as Slack sends it: echoed text objects carry
`emoji: true` (plain_text) or `verbatim: false` (mrkdwn). The second argument answers the way an app would:
`message.update` replaces the message (like `response_url` with `replace_original`), `views` opens,
pushes or updates modals, and `state` holds the current value of every input. Return a promise from
`onAction` or `onPayload` while the app works and Slack's spinner shows after the `actions` block's
elements, or beside the section accessory, that sent the action, with `aria-busy="true"`, until it
settles, resolved or rejected. Handlers that return anything else show no spinner. A pressed `button`
ignores presses for a second (`aria-disabled="true"`), and sends nothing while its own promise is
pending, so give the request a time limit (`signal: AbortSignal.timeout(10_000)`). Other buttons keep working.

```tsx
import {
  BlockKitProvider,
  Message,
  type ActionContext,
  type BlockAction,
} from "@nkootstra/block-kit";

async function handleAction(action: BlockAction, { message }: ActionContext) {
  if (action.action_id === "approve") {
    await fetch("/api/approve", { method: "POST" }); // the block shows a spinner meanwhile
    message?.update({
      blocks: [{ type: "section", text: { type: "mrkdwn", text: ":white_check_mark: Approved" } }],
    });
  }
}

<BlockKitProvider onAction={handleAction}>
  <Message blocks={blocks} />
</BlockKitProvider>;
```

A modal opened through `views` is a dialog: it takes the focus, keeps Tab inside and closes on Escape
as its X does. A `<Modal>` you render yourself is a still that does none of this.
Modal submissions arrive through `onSubmit`. While its promise is pending, Submit sends that view no
second time, so make sure it settles. Submit also checks the inputs in containers, callouts and
other blocks that hold blocks, and a collapsed container with an error in it opens (our own choice, not
recorded: Slack refuses a container in a modal). In a modal and on the Home tab
a collapsed container's content stays on the page, hidden, and its values are in the state. To send interactions to a real Slack app's request URL
instead, see https://docs.block-kit.dev/guides/connecting-your-app.md: `httpTransport({ url, token? })`
in the browser, `createInteractionRelay({ requestUrl, signingSecret, token? })` on the server. The
relay is development and preview tooling (it signs whatever it's sent): keep the signing secret on
the server, set the same `token` on both whenever the route is reachable beyond the developer's
machine, and never deploy it in front of a production app. A failed delivery reaches
`httpTransport`'s `onError` as an `InteractionError`: `error.result` is the app's reply for a non-2xx
status, `undefined` when the request never arrived. `encodeInteraction(payload)` and
`readInteractionResponse(response)` (from `/transport` and `/server`) are the wire format on their
own, for a custom transport or around `postSigned`.

**Rule: every payload the provider reports is built in the browser.** Server code that acts on one
verifies Slack's request signature, takes the acting user from its own session rather than the
payload, and checks each selected value, count and length against what it offered. Text from
users that goes into mrkdwn has `&`, `<` and `>` escaped. Details:
https://docs.block-kit.dev/guides/untrusted-input.md

## Mentions

`<@U123>`, `<#C123>` and `<!subteam^S123>` show raw ids, as Slack does for unknown ones, until you
pass `resolvers` to the provider. Each resolver is synchronous and returns a name or `undefined`:

```tsx
<BlockKitProvider
  resolvers={{
    user: (id) => users.get(id),
    channel: (id) => channels.get(id),
    usergroup: (id) => groups.get(id),
  }}
>
```

A `rich_text` user mention with no `user` resolver shows Slack's gray loading bar (the lookup is
pending); with a `user` resolver that returns `undefined`, the user doesn't exist and it shows
Slack's empty outline instead, as a `contact_card` shows its "could not be displayed" notice.
With `from_llm: true` on the mention it reads "user not found" on gray in place of the outline.

A `canvas_user_mention` is resolved and drawn like a `user` mention.

A rich text `tag` is a label in its `color` (`gray`, `brown`, `purple`, `indigo`, `blue`, `green`, `yellow`,
`orange` or `red`), or a light gray one without it.

In rich text, `style.client_highlight` draws an element on yellow; `style.highlight` and `style.unlink`
draw nothing, as in Slack.

Rich text elements that point at something only Slack can look up have no resolver: a
`workflow_mention`, `message_mention`, `file`, `canvas` or `list_record` shows Slack's pill for
something the viewer can't open ("Deleted workflow", "Private message", "Hidden file", "Private
canvas", "Private list"), whatever
its `text`; a `work_object_mention` (behind its `icon_url`, or its app's icon from
`app: (id) => ({ iconUrl })`, or a placeholder square) and an `attachment_mention` (a pill behind its
`icon_url`, or a plain link) show their `text` linked to `url`,
a `citation` shows Slack's chip, its `index` and `details.display_name` linked to `url` (and, with both
`details.title` and `details.snippet`, a card with them and the host under the pointer; its
`details.citation_type` can also be `external`, with the app's icon, `message`, with only the number, or
`memory`; a `file` keeps its name and link, where Slack reads "file not found" for one it can't find, and so does
a `web` one an AI named (`from_llm` and `is_slack_url`), where Slack reads "source not found"), and a
`team` mention draws nothing, as in Slack. A `link` with `truncated: true` is drawn as a
blue chip with a link icon.

`slackFile: (file) => ({ url, size })` resolves a `slack_file` image (image block or element, or a card's
icon or hero image; a container's icon draws none, as in Slack) to a
loadable URL and its size in bytes (shown as Slack's "(400 kB)", decimal kilobytes); an image block
draws a resolved file at the size of an `image_url`, as Slack does, so return an image at least 600px wide
(1200px for sharp screens), not a small thumbnail. Without a
resolver it shows its alt-text placeholder.

A `rich_text_quote` or `rich_text_list` with `border: 1` is drawn inside a quote, which the quotes and
bordered lists beside it join.

A code block that names its language (a Markdown fence, or `rich_text_preformatted` with Slack's
`language`) is highlighted as Slack does it, with Shiki, which the package imports only then, with
just that language's grammar. Nothing needs setting up, and a page with no such block loads no part
of Shiki. Its colors are the `--sbk-code-*` CSS variables.

`imageSize: (url) => bytes` gives an `image_url` image block's size for the same caption; Slack
shows the size of the image it downloaded, and block-kit doesn't download it, so without this the
caption is left out.

`directory: (source) => entries` lists the people and channels a users, conversations or channels
select offers (`source` is `"users"`, `"conversations"` or `"channels"`), drawn as Slack's rows:
`{ type: "user", id, name, realName?, avatarUrl?, self?, badge?, bot?, presence? }` or
`{ type: "channel", id, name, private? }`. `presence` is `"active"`, `"away"`, `"snoozed"`,
`"away_snoozed"` or `"slackbot"`. A conversations select applies its `filter` to them.
Enter picks a listed match, or a typed Slack ID (`U0123456789`) nothing matches; a name nothing
matches picks nothing. Without `directory`, Enter picks whatever is typed as an ID.

`@nkootstra/block-kit/web-api` builds resolvers (names and `userProfile`) from the Slack Web API.
The bot token never goes to the browser: on the server, `createResolverRelay({ client, token? })`
from `/server` answers lookups with a `WebClient`; in the browser, `useWebApiResolvers` gets
`httpResolverClient({ url })` from `/transport`, created once at module scope. Never construct a
`WebClient` in client code or give the token a `NEXT_PUBLIC_`/`VITE_` prefix.

**Rule: the Slack bot token (`xoxb-…`) and `@slack/web-api` only ever run on the server.** Never
generate code that creates a `WebClient` in a `"use client"` file, a React component, an Astro island
or anything a bundler ships to the browser. Resolver data reaches the browser one of two ways:
`httpResolverClient` asking a `createResolverRelay` route (development and preview tooling: set the
same `token` on both whenever the route is reachable beyond the developer's machine, and don't deploy
it publicly), or names resolved on the server and passed as plain `{ id: name }` maps.
`resolvers.slackFile` returns a URL on the app's own server that downloads the file with the token
(never `url_private`, never a token in a query string); `resolvers.directory` entries are fetched on
the server and passed as data. Scopes: `users:read`, `channels:read` (`groups:read` only for private
channels), `usergroups:read`, and `files:read` for files; never `users:read.email`. Working examples:
https://github.com/nkootstra/block-kit/tree/main/examples

To link mentions to the app's own pages and route links through its router (full examples per
framework: https://docs.block-kit.dev/guides/linking-to-your-app.md):

- `mentionHref={({ type, id }) => url | undefined}`, `type` being `"user"`, `"channel"` or
  `"usergroup"`: channel and user group mentions become links; a user mention keeps opening its
  profile card, whose name links to the URL. Unresolved mentions stay unlinked.
- `linkComponent` renders every link from the payload (and linked mentions). It receives
  `LinkProps` (`href`, `className`, `children`, `target`, `rel`, and `aria-describedby` while a citation's card
  is open); pass them on.
- `identity={{ user: { id } }}` says who is looking: buttons, icon buttons, feedback buttons and checkboxes whose
  `visible_to_user_ids` don't name that user are left out, as in Slack. Without it everyone sees them.
  A button in a data table's cell and checkboxes in an `input` block show for everyone, as in Slack.
  They stay in the page's payload either way, so authorize the action on the server.
- Payload URLs are filtered: links, link buttons and overflow options only follow `http`, `https`,
  `mailto`, `tel`, `slack` or relative URLs; `javascript:`, `data:` and other schemes render without an
  `href` and open nothing. `linkComponent` only gets URLs that passed, so don't re-add a check there,
  and never bypass it by rendering a payload URL into your own `<a>` or `window.open`.
- Relative link and image URLs resolve against the host page, not Slack: a relative `image_url`
  makes the viewer's browser GET that path from the app's own server, with their cookies. Keep GET
  routes free of side effects, or drop relative URLs from untrusted payloads before rendering.
- Every payload image URL goes through the same scheme check (keeping `blob:` and `data:image/`);
  an image block from a `blob:` URL has no "Open in new window" action;
  a bare name such as `a.png` renders as `./a.png`. The built-in blocks render a payload of any
  shape without throwing, on the server and in the browser; custom blocks check their own fields.
  A `ts`, `timeZone`, `app` or `view` prop of the wrong shape (or an unknown zone) counts as missing.
- Payload values reach styles and class names only after a check (hex colors, known alignments,
  single-word class modifiers, and a header level of 1, 2, 3 or 4), because a server render writes
  them into the HTML as they are. A custom block that puts a payload value into `style` or
  `className` needs the same check.

```tsx
import { Link } from "react-router"; // TanStack: "@tanstack/react-router". Next.js: next/link, with href.
import type { LinkProps } from "@nkootstra/block-kit";

function AppLink({ href, ...props }: LinkProps) {
  return href.startsWith("/") ? <Link to={href} {...props} /> : <a href={href} {...props} />;
}
```

These props, and `resolvers`, are functions:

- **Next.js App Router:** put `<BlockKitProvider>` in a `"use client"` file and wrap the page in it;
  `<Message>` can still be imported into the Server Component. Passing a function from a Server
  Component fails with "Functions cannot be passed directly to Client Components".
- **Astro:** render your own React component that owns the provider as an island (`client:load`) and
  pass it only data. A function passed from `.astro` is silently dropped (the mentions render
  unlinked, no error).
- **React Router, TanStack Start, Vite:** pass them to the provider directly.

## Test the Block Kit an app sends

`@nkootstra/block-kit/testing` renders blocks (`renderBlocks(blocks, options?)`) or a modal or Home
tab (`renderView(view, options?)`) into the test's DOM (Vitest on jsdom or happy-dom; React 18.3+;
not tested in Jest) and uses
its elements by `action_id`, label or `{ actionId, blockId }`: `click`, `select`/`deselect` (by
option value or text, or an ID for users/conversations/channels selects; a label or text is written as in the payload
or as `getText()` reads it, with a line break as a space), `type(target, text, {
enter? })`, `pickDate(target, "YYYY-MM-DD")`, `pickTime(target, "HH:mm")`, `openTable(target?)` (a table of more than ten rows; gives the dialog), `submit()`, `close()` (the X, whole stack) and
`back()` (the footer's close, one modal back). Each resolves once the handlers settle; assert `ui.lastAction`, `ui.lastPayload`,
`ui.payloads`, `ui.state`, `ui.errors`, `ui.view` or `ui.getText(target?)`. Compare with
`toMatchObject`: `action_ts` is the clock. `submit()` resolves with the `view_submission` payload,
or rejects with `SubmitBlockedError` (`.errors`) when Slack's own checks stop it, or with
empty `.errors` while an earlier submission is pending. Interactions
open the collapsed containers around an element first; `findElement` returns `null`
for it until then. Input-block elements send no action without `dispatch_action`. Options take `onAction`, `onSubmit` (return a
`response_action`), `onOptions`, `identity`, `resolvers`; `boltTransport(app)` runs a Bolt app's
listeners in process instead, and `sendToBolt(app, payload)` returns what one acked; neither stubs the Web API, so
set the app's `clientOptions.slackApiUrl` to a stand-in or its calls go to slack.com. Import the entry from
test files only. Call
`cleanup()` after each test unless the runner has a global `afterEach` (importing the entry
registers it there unless `BLOCK_KIT_TESTING_NO_AUTO_CLEANUP` is set). An external select needs a
`{ query }` of at least its `min_query_length` (default 3). Don't fake timers around `select` on an
external select or `type` on an `on_character_entered` input: they wait on the real clock. Details:
https://docs.block-kit.dev/guides/testing.md

```ts
import { renderView } from "@nkootstra/block-kit/testing";

const ui = renderView(modal);
await ui.type("Title", "Printer on fire");
await ui.select("priority", "high");
const payload = await ui.submit();
expect(payload.view.state.values).toMatchObject({
  title_block: { title: { value: "Printer on fire" } },
});
```

## Things that trip people up

- **Server rendering:** the main entry ships `"use client"`, so import components straight into a
  Next.js Server Component. Always pass `ts` (the message's Slack timestamp) and `timeZone` (such as
  `"Europe/Amsterdam"`) to a server-rendered `<Message>`; without them the component stamps the
  current time, or shows the server's time zone, and hydration mismatches. A rich text `date` with a
  `timezone` is shown in that zone instead. Under a Content Security
  Policy that forbids inline styles, image block photos, chart colors, data table columns and emoji
  sizes appear only once the page hydrates; HTML that never hydrates needs
  `style-src-attr 'unsafe-inline'`. A chart has its final height in the server's HTML; a bar, line
  or area chart takes its real width when the page hydrates.
- **Theme:** `theme="light" | "dark"` on the provider forces a color scheme; otherwise the page's
  `data-theme` or the system preference applies. Colors are `--sbk-*` CSS custom properties,
  including callout backgrounds (`--sbk-callout-<color>-bg`), chart series colors
  (`--sbk-chart-1` to `-12`, and `-lift` for hover) and area chart fills (`--sbk-chart-area-1` to
  `-12`).
- **Focus after a button press:** a `button` keeps the focus after a click, Enter or Space, as
  in Slack. A `confirm` dialog takes the focus and gives it back to its button. It starts on the
  dialog itself. `*bold*` and `` `code` `` in its `text` stay as typed, as in Slack; links, mentions and
  emoji work. A multi-select beside a section asks inside its selection dialog instead: there the deny
  button has the focus and goes back to the picks, and its `text` shows as written: no formatting, links,
  mentions or emoji, `&`, `<` and `>` as `&amp;`, `&lt;` and `&gt;`, and a line
  break as a space.
- **Line breaks in `mrkdwn`, `plain_text`**, `rich_text` and table cells start a new line, as in Slack,
  and each blank line leaves a gap of 8px (in a mrkdwn quote or code block it is a whole line).
  In `plain_text` with `emoji: false` they stay a space.
- **Bare URLs in mrkdwn** take in a `*`, `_` or `~` typed right after their path, as in Slack, so
  `*https://example.com/a*` isn't bold. Write `*<https://example.com/a>*`. A URL is a link in inline code
  and code blocks too, bare or in `<...>`; one right after an escaped `&lt;` isn't. Mentions and
  dates are drawn there as well. Escape `<` as `&lt;` to show it as typed. Inline code stays on one
  line: with a line break between its backticks, it shows as typed.
- **Addresses without `http://`** in mrkdwn (`example.com/a`, `name@example.com`) are links when Slack
  links their ending: `.com`, `.nl`, `.io` and `.app` do, `.dev`, `.zip` and `README.md` don't. Write
  `<https://example.dev>` to be sure of a link, or set `verbatim: true` for none.
- **Bare URLs in a `markdown` block** are text, as in Slack, right after a letter, an emoji, a quote or one
  of `[ { , : = /`: `"https://example.com"`, `See:https://example.com`. Put a space before one, or write
  `<https://example.com>`. A `;` at the end is part of the link. A `www.` address is a link after a
  quote or one of those marks too. `example.com` without `www.` or `https://` is text.
- **Marks inside a link's text in a `markdown` block** (`[**docs**](https://example.com)`) are left out, as in
  Slack. Put them around the link: `**[docs](https://example.com)**`.
- **Disabled elements:** `disabled: true` on any interactive element grays it out and sends nothing,
  as in Slack; `disabled_reason` (a `plain_text` object) is its tooltip (150ms after the
  pointer comes, at once on keyboard focus) and its description for screen readers. Controls get
  `aria-disabled`, not `disabled` (a date field and radio buttons get `disabled`), so look for that
  in tests. The testing helpers throw when told to use one.
- **Hover menus on charts, images and tables** act in the page only, as in Slack, and never call
  `onAction`: a chart's View as table (a modal) and Download chart data (a `.tsv`), with Copy as
  image disabled; an image's Copy link and Hide image (which only closes the menu in a
  `container`); a table's Copy table and Download table.
  A `table` block keeps both buttons at the right edge of the message, even for a narrow table.
- **Long tables:** a `table`, or a table in a `markdown` block, of more than ten rows, header
  included, draws the first ten, also in a server render; a modal draws them all. A click on it or
  on "Open full table" opens every row in a dialog named "Table", without calling `onAction`; Copy
  table and Download table give every row. In tests, open the dialog before you look for a later row
  or a link in a cell: `const dialog = await ui.openTable(target?)` with the testing helpers.
- **Downloads and data tables:** Download chart data and Download table show the same down arrow
  above a line. Downloaded files prefix a cell that would run as a spreadsheet formula with `'`. A
  data table cell that's cut off expands in place (Expand cell) the same way, without calling
  `onAction`, and a data table's Search filters its rows in the page. A button in a data table (an
  `action_cell`) does call `onAction`, with the table's `block_id`. A data table's columns share its
  width by their longest cell (8 to 40 characters' weight, never under 120px), not equally. Its
  pager is one Tab stop with arrow keys, and `row_header_column_index` picks the column that names
  each row.
- **An image block's `alt_text`** shows in Slack's tooltip while the pointer rests on the image; an image
  element, beside a section or in a `context` block, has it as its `title`. A tap or the keyboard doesn't show it.
- **An image's caret** is a 24px icon button with a 16px glyph, named "Image preview", as Slack names it (it used to
  be "image"), with `aria-expanded` and Slack's tooltip of the same name. Pressing it hides and
  shows the image. In a modal, on the Home tab and in a container there is no caret. A video's caret
  looks the same but is decoration: there is no player to expand.
- **A card's `hero_image`** fills a 4:3 box, as in Slack; an image of another shape is cropped to it.
- **A card's `slack_icon`** draws all 54 icons Slack documents, listed at
  https://docs.block-kit.dev/blocks/card.md, with the package's own drawings at Slack's size; any other
  name shows a neutral badge with the name in a tooltip. An `icon` image takes precedence over
  `slack_icon`.
- **Hover cards on links, citations and unresolved mentions**, as in Slack, open on pointer hover only (not
  keyboard focus) and close on Escape. A mrkdwn or rich text link shows its URL with Open in new tab
  and Copy link buttons (the link sits in a `<span>` that takes the pointer events, so
  `linkComponent` needn't forward them), but not a link or citation in a `rich_text_input` field. A `markdown` link to a host name with a port (`localhost:3000`) has the card but opens nothing: write `http://` in front. Nor does a mrkdwn or `markdown` link with `//` after a scheme that isn't followed (`ftp://example.com`) open anything, though it has the card. `javascript:`, `data:` and `vbscript:` addresses have none; an unresolved channel mention says why its name is hidden (one with an id under nine characters shows as plain `#id` text), and a rich text
  `message_mention` says why the message can't be shown.
- **Link buttons** show their `http` or `https` `url` in a tooltip on hover and keyboard focus, as in Slack: in
  lower case and cut after 500 characters, while the button opens the URL as written. A `mailto:` one reads
  "Contact name@example.com in Slack"; any other URL, and one with a space, has none.
- **Charts** are never narrower than 400px, as in Slack: in a narrower message the card scrolls
  sideways inside the block, its More actions button with it (the page doesn't scroll sideways).
  Hovering a bar, point or slice shows Slack's tooltip, which slides after the pointer and fades in
  and out.
- **Tooltips after Escape:** when Escape closes a menu, chart table or confirm dialog the mouse opened,
  the button gets the focus back without its tooltip, as in Slack, unless Tab was pressed since or the
  pointer still rests on the button.
- **Touch, reduced motion and high contrast:** hover styles apply only to a precise pointer (a
  mouse or trackpad); with reduced motion on, nothing slides or scales (fades stay); in forced
  colors (high contrast), focused controls, primary and danger buttons, a data table's current page,
  highlighted rows, pressed formatting buttons, menus, calendars, hover cards, dialogs and
  attachment color bars get an outline, and a chosen day or time stays marked. A desktop message
  looks the same either way. Details: https://docs.block-kit.dev/guides/theming.md
- **Print:** browsers leave out backgrounds, but image block photos, checked checkboxes, list bullets,
  attachment color bars and the colors of a chart's legend print anyway. Fills of buttons, code and quote bars don't.
  A table of more than ten rows prints ten, with its "Open full table" button.
- **Attachments** of a `message` object show a color bar and, of more than five `blocks`, the first five
  with a "Show more" button. The rest are on the page but `hidden`, so a test by role presses the
  button first. A `section`'s text and each of its fields there stop after five lines or 300 characters
  with the same button, unless the section has `expand: true`. A print has everything.
- **A task's `details` and `output`** in a `plan` or `task_card` stop after three lines or 250
  characters, each with a "Show more" button of its own. Nothing turns that off.
  The block slides open and closed in 240 ms, or immediately with reduced motion on.
- **A `layout` block** puts up to three blocks beside each other in a row. A row that doesn't fit
  wraps, and then drops the `horizontal_alignment` of all its items, as in Slack. Blocks in it
  without a `block_id` get one numbered across the rows (`<layout's block_id>-0`, `-1`, …). Its
  `fallback` is for Slack clients that don't know the block and is never drawn here.
- **Unknown block types** render the block's `fallback` array in their place when it has one.

## Entry points

| Import                            | Contains                                                    |
| --------------------------------- | ----------------------------------------------------------- |
| `@nkootstra/block-kit`            | Components, the provider, hooks and payload builders        |
| `@nkootstra/block-kit/styles.css` | The stylesheet                                              |
| `@nkootstra/block-kit/mrkdwn`     | The mrkdwn parser, without React                            |
| `@nkootstra/block-kit/transport`  | Browser-safe: interactions to the app, lookups to the relay |
| `@nkootstra/block-kit/server`     | Server only, dev tooling: interaction and resolver relays   |
| `@nkootstra/block-kit/web-api`    | Resolvers backed by the Slack Web API                       |
| `@nkootstra/block-kit/testing`    | Tests only: use elements, assert the payloads Slack sends   |

## Developing a Slack app without Slack

`npx @nkootstra/block-kit dev` (the package's `block-kit` command) runs a local Slack stand-in at
http://localhost:4000. It has a channel, the app's DM and Home tab, and the modal stack. It sends
`block_actions`, `view_submission`, `view_closed`, `block_suggestion`, slash commands and
`message`/`app_mention`/`app_home_opened` events to the app's request URL, signed with the signing
secret. It also answers `auth.test`, `chat.postMessage`/`postEphemeral`/`update`/`delete`,
`views.open`/`push`/`update`/`publish`, `users.info`, `conversations.info` and `response_url`.

- Defaults: request URL `http://localhost:3000/slack/events`, signing secret
  `block-kit-dev-secret`, any `xoxb-` token. Change them with `--app-port <n>` (short for
  `http://localhost:<n>/slack/events`) or `--request-url`, `--signing-secret` and `--bot-token`.
  The environment variables are `BLOCK_KIT_REQUEST_URL` (or `SLACK_REQUEST_URL`),
  `SLACK_SIGNING_SECRET` and `SLACK_BOT_TOKEN`. A flag wins, then the environment, then
  `--config <file>`.
- When the app is down, slow (over 3 seconds, as in Slack), or answers 401/403 (signing secrets
  differ) or 404 (wrong path), the page's banner names the cause. It recovers without a restart.
- The page runs on the project's installed `react` and `react-dom`; without them the command
  exits with "can't find react and react-dom". It answers only requests addressed to `localhost`,
  `127.0.0.1`, `[::1]` or its `--host`, and refuses cross-site requests to its Web API.
- Bolt: `new App({ token, signingSecret, clientOptions: { slackApiUrl: "http://localhost:4000/api/" } })`.
  Start `block-kit dev` first, because Bolt calls `auth.test` on start.
- A `trigger_id` works once, for 3 seconds, as in Slack. Call `ack()` before `views.open`.
- Details: https://docs.block-kit.dev/guides/local-development.md

## Where to look next

- Every block: https://docs.block-kit.dev/blocks.md
- Every element: https://docs.block-kit.dev/elements.md
- A Slack agent's messages (`plan`, `task_card`, `feedback_buttons`), updated as its tasks finish:
  https://docs.block-kit.dev/guides/agent-messages.md
- Complete payloads for common messages, modals and Home tabs: https://docs.block-kit.dev/examples.md
- Slack's limits on blocks, elements and text, which the renderer doesn't enforce:
  https://docs.block-kit.dev/reference/limits.md
- A JSON editor with a live preview: https://docs.block-kit.dev/guides/block-kit-editor.md
- To show a user a payload rendered without writing code: the Block Kit playground at
  https://play.block-kit.dev renders pasted JSON as a message, modal or Home tab, and its links use
  Block Kit Builder's URL format
- Provider props: https://docs.block-kit.dev/reference/block-kit-provider.md
- Linking mentions and links into your app: https://docs.block-kit.dev/guides/linking-to-your-app.md
- Modals: https://docs.block-kit.dev/guides/modals.md
- Theming: https://docs.block-kit.dev/guides/theming.md
- How closely each block and element matches Slack, and which states aren't compared against a
  capture of Slack's rendering yet: https://docs.block-kit.dev/fidelity.md
