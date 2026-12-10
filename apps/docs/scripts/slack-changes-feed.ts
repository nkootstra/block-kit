// Writes the "What changed in Slack's Block Kit" feed (data/slack-changes.ts) to
// `dist/slack-changes/rss.xml` after `blume build`. Blume generates RSS only for content types
// made of pages, as it does /changelog/rss.xml for the releases, and these entries live in one data
// file on one page. headers.ts gives the file the RSS content type.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { renderSlackChangesFeed, SLACK_CHANGES_FEED_PATH } from "../data/slack-changes-render";
import { slackChanges } from "../data/slack-changes";

const site = "https://docs.block-kit.dev";
const target = join(resolve(import.meta.dir, ".."), "dist", SLACK_CHANGES_FEED_PATH);

await mkdir(dirname(target), { recursive: true });
await writeFile(target, renderSlackChangesFeed(slackChanges, site));
