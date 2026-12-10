# Block Kit for React

`@nkootstra/block-kit` renders Slack [Block Kit](https://docs.slack.dev/block-kit/) JSON in React, pixel-for-pixel the way Slack does. Pass it the `blocks` your app sends to `chat.postMessage` or `views.open` and it draws the message, modal or Home tab, with working buttons, menus, date pickers and inputs.

Documentation: **<https://docs.block-kit.dev>**

To try it without installing anything, paste your JSON into the [Block Kit playground](https://play.block-kit.dev): it renders the message, modal or Home tab with this package and shows the payload each click sends. No Slack sign-in.

## Install

The package needs React 18 or later.

```sh
bun add @nkootstra/block-kit @fontsource/lato @fontsource/roboto-mono
```

Import the stylesheet and fonts once, near the root of your app, then render a message:

```tsx
import "@nkootstra/block-kit/styles.css";
import "@fontsource/lato/400.css";
import "@fontsource/lato/700.css";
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
| `@nkootstra/block-kit/mrkdwn`     | The mrkdwn parser, without React                                                                                 |
| `@nkootstra/block-kit/transport`  | Browser-safe: sends interactions to your app, and resolver lookups to your server                                |
| `@nkootstra/block-kit/server`     | Server only, development tooling: signs and relays interactions, and answers resolver lookups with the bot token |
| `@nkootstra/block-kit/web-api`    | User, channel, usergroup and profile resolvers backed by the Slack Web API                                       |
| `@nkootstra/block-kit/testing`    | Tests only: renders blocks or a view, uses its elements, and records the payloads Slack would send               |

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
- **A new landing-page headline or new proof images:** recapture the images with
  `bun run compare -- message/deploy-approval --scale=2`, recount `apps/site/src/lib/proof.ts`, and
  rerun `bun run --cwd tools/video render` for the social card.

## License

[MIT](../LICENSE)
