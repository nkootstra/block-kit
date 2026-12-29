# Block Kit for React

[![Checked against Slack](https://img.shields.io/endpoint?url=https%3A%2F%2Fdocs.block-kit.dev%2Ffidelity.json)](https://docs.block-kit.dev/fidelity)

`@nkootstra/block-kit` renders Slack [Block Kit](https://docs.slack.dev/block-kit/) JSON in React, pixel-for-pixel the way Slack does. Pass it the `blocks` your app sends to `chat.postMessage` or `views.open` and it draws the message, modal or Home tab, with working buttons, menus, date pickers and inputs.

Documentation: **<https://docs.block-kit.dev>**

To try it without installing anything, paste your JSON into the [Block Kit playground](https://play.block-kit.dev): it renders the message, modal or Home tab with this package and shows the payload each click sends. No Slack sign-in.

Hover over a [table block](https://docs.block-kit.dev/blocks/table) to download a CSV (the button shows a down arrow above a line, as a chart's Download chart data does) or copy the cells. The buttons stay at the right edge of the message, even when the table is narrow. A table of more than ten rows shows the first ten, except in a modal; click it to open all of them.

A `plan` or `task_card` slides open and closed in 240 ms. With reduced motion on, it opens and closes immediately.

## Install

The package needs React 18 or later.

```sh
bun add @nkootstra/block-kit @fontsource/roboto-mono
```

Import the stylesheet and fonts once, near the root of your app, then render a message:

```tsx
import "@nkootstra/block-kit/styles.css";
import "@nkootstra/block-kit/fonts.css";
import { BlockKitProvider, Message } from "@nkootstra/block-kit";

export function App() {
  return (
    <BlockKitProvider>
      <Message
        blocks={[
          { type: "section", text: { type: "mrkdwn", text: "*Hello* from Block Kit :wave:" } },
        ]}
      />
    </BlockKitProvider>
  );
}
```

The [installation guide](https://docs.block-kit.dev/installation) lists the remaining font weights and the entry points, and the [quickstart](https://docs.block-kit.dev/quickstart) wires up an interactive approval message.

## Entry points

| Import                            | What it contains                                                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `@nkootstra/block-kit`            | Components, the provider, hooks and payload builders                                                             |
| `@nkootstra/block-kit/styles.css` | The stylesheet                                                                                                   |
| `@nkootstra/block-kit/fonts.css`  | Lato 3, the text font Slack draws, as `Slack-Lato`                                                               |
| `@nkootstra/block-kit/mrkdwn`     | The mrkdwn parser, without React                                                                                 |
| `@nkootstra/block-kit/transport`  | Browser-safe: sends interactions to your app, and resolver lookups to your server                                |
| `@nkootstra/block-kit/server`     | Server only, development tooling: signs and relays interactions, and answers resolver lookups with the bot token |
| `@nkootstra/block-kit/web-api`    | User, channel, usergroup and profile resolvers backed by the Slack Web API                                       |
| `@nkootstra/block-kit/testing`    | Tests only: renders blocks or a view, uses its elements, and records the payloads Slack would send               |

## Develop your Slack app without Slack

```sh
npx @nkootstra/block-kit dev
```

This starts a local stand-in for Slack at http://localhost:4000: a channel, your app's DM and Home
tab, and its modals, drawn with this package. Clicks, modal submits, slash commands and messages go
to your app's request URL (`http://localhost:3000/slack/events` by default), signed the way Slack
signs them. Your app's Web API calls (`chat.postMessage`, `views.open`, `respond()`, ...) show up on
the page. You don't need a workspace, a tunnel or a real bot token.

For Bolt, set `signingSecret: "block-kit-dev-secret"`, use any `xoxb-` token and pass
`clientOptions: { slackApiUrl: "http://localhost:4000/api/" }`. If your app isn't on port 3000, pass
`--app-port`. The
[guide](https://docs.block-kit.dev/guides/local-development) lists the methods it emulates and its
options.

## License

[MIT](./LICENSE). The fonts and the emoji names come from others; their licenses are in
[THIRD-PARTY-NOTICES.txt](./THIRD-PARTY-NOTICES.txt).
