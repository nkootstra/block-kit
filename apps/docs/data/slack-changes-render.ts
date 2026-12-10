// The "What changed in Slack's Block Kit" entries (data/slack-changes.ts) as text, for the places
// that don't render the page's <SlackChanges /> component:
// - renderSlackChangesFeed: the RSS 2.0 feed, in the shape Blume writes /changelog/rss.xml
//   (blume/src/deploy/rss.ts). Blume builds feeds from pages only, so scripts/slack-changes-feed.ts
//   writes this one after the build. Each item links its entry's anchor on /slack-changes.
// - renderSlackChangesMarkdown: the list as Markdown, which blume.config.ts gives Blume
//   (`agents.markdownComponents`) for the page's Markdown copy, llms-full.txt and the MCP server.
import type { SlackChange } from "./slack-changes";

export const SLACK_CHANGES_PATH = "/slack-changes";
export const SLACK_CHANGES_FEED_PATH = `${SLACK_CHANGES_PATH}/rss.xml`;
export const SLACK_CHANGES_TITLE = "What changed in Slack's Block Kit";
export const SLACK_CHANGES_DESCRIPTION =
  "Changes in how Slack renders and runs Block Kit, as Block Kit Builder shows them, tracked by block-kit, each dated and linked to the @nkootstra/block-kit pull request that followed it. block-kit is not affiliated with Slack.";

/** Newest first; entries of one day keep their order in the data file. */
export function newestFirst(changes: readonly SlackChange[]): SlackChange[] {
  return [...changes].sort((a, b) => b.date.localeCompare(a.date));
}

/** A pull request URL's label: `#488`. */
export function prLabel(url: string): string {
  return `#${url.split("/").at(-1)}`;
}

/** An entry's month, `December 2026`, for the page's headings. */
export function monthOf(date: string): string {
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/** An entry's day, `6 December 2026`. */
export function dayOf(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

const plain = (text: string) => text.replaceAll("`", "");

const escapeXml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** The item's text: the sentence, the before and after values, the note, then the PRs. */
export function itemDescription(change: SlackChange): string {
  const parts = [plain(change.description)];
  if (change.before) parts.push(`Before: ${plain(change.before)}.`);
  if (change.after) parts.push(`Now: ${plain(change.after)}.`);
  if (change.note) parts.push(plain(change.note));
  parts.push(`Followed in ${change.prs.join(", ")}.`);
  return parts.join(" ");
}

/** The feed as an RSS 2.0 document. `site` is the docs' origin, without a trailing slash. */
export function renderSlackChangesFeed(changes: readonly SlackChange[], site: string): string {
  const page = `${site}${SLACK_CHANGES_PATH}`;
  const channel = [
    `  <title>${escapeXml(SLACK_CHANGES_TITLE)}</title>`,
    `  <link>${escapeXml(page)}</link>`,
    `  <description>${escapeXml(SLACK_CHANGES_DESCRIPTION)}</description>`,
    `  <atom:link href="${escapeXml(`${site}${SLACK_CHANGES_FEED_PATH}`)}" rel="self" type="application/rss+xml" />`,
  ];
  const items = newestFirst(changes).map((change) => {
    const link = `${page}#${change.id}`;
    return [
      "  <item>",
      `    <title>${escapeXml(`${change.area}: ${plain(change.title)}`)}</title>`,
      `    <link>${escapeXml(link)}</link>`,
      `    <guid isPermaLink="true">${escapeXml(link)}</guid>`,
      `    <description>${escapeXml(itemDescription(change))}</description>`,
      `    <pubDate>${new Date(`${change.date}T00:00:00Z`).toUTCString()}</pubDate>`,
      "  </item>",
    ].join("\n");
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
${channel.join("\n")}
${items.join("\n")}
</channel>
</rss>
`;
}

/** The entries as Markdown: a heading per month, a section per entry. */
export function renderSlackChangesMarkdown(changes: readonly SlackChange[]): string {
  const lines: string[] = [];
  let month = "";
  for (const change of newestFirst(changes)) {
    if (monthOf(change.date) !== month) {
      month = monthOf(change.date);
      lines.push(`## ${month}`, "");
    }
    lines.push(`### ${change.title}`, "");
    lines.push(`${dayOf(change.date)} · ${change.area} · ${change.kind}`, "");
    lines.push(change.description, "");
    if (change.before) lines.push(`- Before: ${change.before}`);
    if (change.after) lines.push(`- Now: ${change.after}`);
    if (change.before || change.after) lines.push("");
    if (change.note) lines.push(change.note, "");
    lines.push(
      `Followed in ${change.prs.map((url) => `[${prLabel(url)}](${url})`).join(", ")}.`,
      "",
    );
  }
  return lines.join("\n").trimEnd();
}
