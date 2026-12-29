<p align="center">
  <img src="../apps/site/public/icon.svg" alt="" width="64" height="64" />
</p>

<h1 align="center">Block Kit for React</h1>

<p align="center">
  <code>@nkootstra/block-kit</code> renders Slack Block Kit JSON in React, pixel-for-pixel the way Slack does.
</p>

<p align="center">
  <a href="https://block-kit.dev">Website</a> ·
  <a href="https://docs.block-kit.dev">Docs</a> ·
  <a href="https://play.block-kit.dev">Playground</a> ·
  <a href="https://www.npmjs.com/package/@nkootstra/block-kit">npm</a>
</p>

[![The Block Kit JSON of a deploy approval message beside the message block-kit draws from it, with a badge saying its pixels match Slack's capture of the same message](../apps/site/public/social/card.png)](https://block-kit.dev/social/card.mp4)

Pass it the [Block Kit](https://docs.slack.dev/block-kit/) `blocks` your app sends to
`chat.postMessage` or `views.open` and it draws the message, modal or Home tab, with working
buttons, menus, date pickers and inputs. That includes the blocks a Slack AI agent posts, such as
`plan` and `task_card`, so you can preview your agent's messages outside Slack. Both blocks slide open and
closed in 240 ms. With reduced motion on, they open and close immediately.

**Checked against Slack itself.** The rendering is compared, pixel by pixel, against captures of
Slack's own rendering from Block Kit Builder, in its light and dark themes and in its mobile
preview. Every pull request that touches rendering runs the comparison.
[`tools/visual`](../tools/visual/README.md) explains how.

To try it without installing anything, paste your JSON into the [Block Kit playground](https://play.block-kit.dev): it renders the message, modal or Home tab with this package and shows the payload each click sends. No Slack sign-in.

Hover over a [table block](https://docs.block-kit.dev/blocks/table) to download a CSV (the button shows a down arrow above a line, as a chart's Download chart data does) or copy the cells. The buttons stay at the right edge of the message, even when the table is narrow.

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

## For coding agents

The docs run an MCP server at `https://docs.block-kit.dev/mcp`, and `npx skills add nkootstra/block-kit`
installs the package's agent skill. [Give your coding agent the docs](https://docs.block-kit.dev/installation#give-your-coding-agent-the-docs)
has the details.

## Repository layout

| Path                                          | What it is                                                                         |
| --------------------------------------------- | ---------------------------------------------------------------------------------- |
| [`packages/block-kit`](../packages/block-kit) | The published package                                                              |
| [`apps/docs`](../apps/docs)                   | [docs.block-kit.dev](https://docs.block-kit.dev), and the agent skill              |
| [`apps/playground`](../apps/playground)       | [play.block-kit.dev](https://play.block-kit.dev)                                   |
| [`apps/site`](../apps/site)                   | [block-kit.dev](https://block-kit.dev)                                             |
| [`fixtures`](../fixtures)                     | Block Kit payloads, with the captures of Slack's rendering they're checked against |
| [`tools/visual`](../tools/visual/README.md)   | Captures Slack's rendering and compares ours against it                            |
| [`examples`](../examples)                     | Next.js and Vite + Hono apps that keep the bot token on the server                 |

## Contributing

This is a Bun workspace run with Turborepo. `bun install`, then `bun run check` runs the checks CI
runs, bar the visual comparison. [`CONTRIBUTING.md`](../CONTRIBUTING.md) has the rules a pull request follows, and
[`tools/visual`](../tools/visual/README.md) how the comparison against Slack works.

## One-time setup

How the sites deploy is written where it runs: the workflows in `.github/workflows` and the
`wrangler.jsonc` and Worker of each app. What follows is what was set up once by hand.

### Cloudflare

1. Make sure the `block-kit.dev` and `kootstra.io` zones are on the Cloudflare account you deploy to. The first deploy creates the `docs.block-kit.dev` and `block-kit.kootstra.io` DNS records and certificates itself.
2. Create an API token under **My Profile → API Tokens** from the **Edit Cloudflare Workers** template. Limit **Account Resources** to your account and **Zone Resources** to `block-kit.dev` and `kootstra.io`.
3. Add two repository secrets under **Settings → Secrets and variables → Actions**:

   | Secret                  | Value                                                              |
   | ----------------------- | ------------------------------------------------------------------ |
   | `CLOUDFLARE_API_TOKEN`  | The token from step 2                                              |
   | `CLOUDFLARE_ACCOUNT_ID` | The account ID shown on the account's **Workers & Pages** overview |

4. Previews use the same repository secrets and need no environment: the `/preview` comment check decides who can deploy them.

Wrangler lives in `tools/deploy`, a package outside the Bun workspaces with its own `bun.lock`, so a
root `bun install` doesn't fetch it: only the deploy and preview jobs install it. Its version is
pinned exactly in `tools/deploy/package.json`; to take a newer one, change it there and run
`bun install` in `tools/deploy`.

To deploy by hand from a local build instead, install it, log in once with
`tools/deploy/node_modules/.bin/wrangler login`, then:

```sh
(cd tools/deploy && bun install)
bunx turbo run build --filter=@nkootstra/block-kit-docs
cd apps/docs && ../../tools/deploy/node_modules/.bin/wrangler deploy
```

### R2 bucket for visual previews

1. Create the `block-kit-visual` R2 bucket, attach the custom domain `cdn.block-kit.dev` and add a
   lifecycle rule that deletes objects under the `pr-` prefix after 30 days. The bucket also holds
   the sample images under `samples/`, which fixtures and docs link to and which must stay
   ([`fixtures/assets/samples`](../fixtures/assets/samples/CREDITS.md)).
2. Create an API token with **Workers R2 Storage Bucket Item Write** and **Read**, limited to that
   bucket. R2's S3 API authenticates with it: the access key ID is the token's ID, the secret is the
   SHA-256 hash of its value.
3. Add `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` as repository secrets. The workflow also uses
   `CLOUDFLARE_ACCOUNT_ID`.

### Redo by hand when something changes

- **Upgrading Blume:** regenerate `patches/blume@<version>.patch` with `bun patch blume`.
  `apps/docs/components/blume-copy-buttons.test.ts` fails if the upgrade drops it.
- **Checking the docs content security policy:** build with
  `bunx turbo run build --filter=@nkootstra/block-kit-docs`. From `apps/docs`, run
  `../../tools/deploy/node_modules/.bin/wrangler dev --local` to serve the build with its headers.
  In Chromium, check the page response for `Content-Security-Policy-Report-Only`. Watch the
  console as you click Approve and open JSON on `/examples`, then pick a date on
  `/elements/date-picker`. Violations do not block resources or go to a reporting endpoint.
  If an inline script changes, review it before updating its hash in `apps/docs/scripts/headers.ts`.
  Use `inlineScriptHashes` from `tools/csp/csp.ts` on the built HTML to find the new hash.
- **A new landing-page headline or new proof images:** recapture the images with
  `bun run compare -- message/deploy-approval --scale=2`, recount `apps/site/src/lib/proof.ts`, and
  rerun `bun run --cwd tools/video render` for the social card.

## License

[MIT](../LICENSE). Not affiliated with Slack.
