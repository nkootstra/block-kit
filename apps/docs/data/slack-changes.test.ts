import { describe, expect, test } from "bun:test";
import { slackChanges, type SlackChange } from "./slack-changes";
import {
  itemDescription,
  renderSlackChangesFeed,
  renderSlackChangesMarkdown,
} from "./slack-changes-render";

const KEYS = new Set([
  "id",
  "date",
  "area",
  "kind",
  "title",
  "description",
  "before",
  "after",
  "note",
  "prs",
]);
const TEXT = ["area", "title", "description", "before", "after", "note"] as const;
const OPTIONAL = new Set<string>(["before", "after", "note"]);
const PR_URL = /^https:\/\/github\.com\/nkootstra\/block-kit\/pull\/[1-9]\d*$/;

const isRealDate = (date: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).toISOString().startsWith(date);

describe("slack-changes data", () => {
  test("has entries", () => {
    expect(slackChanges.length).toBeGreaterThan(0);
  });

  test.each(slackChanges.map((change) => [change.id, change] as const))(
    "%s has the documented shape",
    (_, change) => {
      for (const key of Object.keys(change)) expect(KEYS).toContain(key);
      expect(isRealDate(change.date)).toBe(true);
      expect(change.id).toMatch(/^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(change.id.startsWith(`${change.date}-`)).toBe(true);
      expect(["new", "visual", "behaviour"]).toContain(change.kind);
      for (const key of TEXT) {
        const value = change[key];
        if (value === undefined && OPTIONAL.has(key)) continue;
        if (typeof value !== "string") throw new Error(`${key} must be a string`);
        expect(value.length).toBeGreaterThan(0);
        expect(value.trim()).toBe(value);
        // Code spans only: links and emphasis would show as typed in the feed.
        expect(value).not.toMatch(/\]\(|\*\*|\n/);
        // Backticks come in pairs.
        expect((value.match(/`/g) ?? []).length % 2).toBe(0);
      }
      // One sentence, ending in a full stop; the title is a headline without one.
      expect(change.description).toMatch(/[.]$/);
      expect(change.description.slice(0, -1)).not.toMatch(/[.!?] [A-Z]/);
      expect(change.title).not.toMatch(/[.]$/);
    },
  );

  test.each(slackChanges.map((change) => [change.id, change] as const))(
    "%s links pull requests in this repository",
    (_, change) => {
      expect(change.prs.length).toBeGreaterThan(0);
      for (const url of change.prs) expect(url).toMatch(PR_URL);
      expect(new Set(change.prs).size).toBe(change.prs.length);
    },
  );

  test("ids are unique", () => {
    const ids = slackChanges.map((change) => change.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("entries are listed newest first", () => {
    const dates = slackChanges.map((change) => change.date);
    expect(dates).toEqual(dates.toSorted().toReversed());
  });

  test("the type allows every documented key", () => {
    const change: Required<SlackChange> = {
      id: "2026-01-01-example",
      date: "2026-01-01",
      area: "section",
      kind: "new",
      title: "Example",
      description: "An example.",
      before: "a",
      after: "b",
      note: "c",
      prs: ["https://github.com/nkootstra/block-kit/pull/1"],
    };
    expect(Object.keys(change).toSorted()).toEqual([...KEYS].toSorted());
  });
});

describe("slack-changes feed", () => {
  const site = "https://docs.block-kit.dev";
  const xml = renderSlackChangesFeed(slackChanges, site);

  test("is an RSS 2.0 channel that links its page and itself", () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"')).toBe(true);
    expect(xml).toContain(`<link>${site}/slack-changes</link>`);
    expect(xml).toContain(`<atom:link href="${site}/slack-changes/rss.xml" rel="self"`);
  });

  test("has an item per entry, linking its anchor, newest first", () => {
    const guids = [...xml.matchAll(/<guid isPermaLink="true">([^<]+)<\/guid>/g)].map((m) => m[1]);
    expect(guids).toEqual(slackChanges.map((change) => `${site}/slack-changes#${change.id}`));
    expect(xml.match(/<pubDate>/g)?.length).toBe(slackChanges.length);
  });

  test("escapes text and leaves out code backticks", () => {
    const change: SlackChange = {
      id: "2026-01-01-escape",
      date: "2026-01-01",
      area: "mrkdwn",
      kind: "visual",
      title: "Mentions & `<#C123>`",
      description: "A `<#C123>` mention shows as text.",
      prs: ["https://github.com/nkootstra/block-kit/pull/1"],
    };
    const out = renderSlackChangesFeed([change], site);
    expect(out).toContain("<title>mrkdwn: Mentions &amp; &lt;#C123&gt;</title>");
    expect(out).toContain("<pubDate>Thu, 01 Jan 2026 00:00:00 GMT</pubDate>");
    expect(itemDescription(change)).toBe(
      "A <#C123> mention shows as text. Followed in https://github.com/nkootstra/block-kit/pull/1.",
    );
  });
});

describe("slack-changes Markdown", () => {
  const markdown = renderSlackChangesMarkdown(slackChanges);

  test("lists every entry with its pull requests", () => {
    for (const change of slackChanges) {
      expect(markdown).toContain(`### ${change.title}\n`);
      for (const url of change.prs) expect(markdown).toContain(`](${url})`);
    }
  });

  test("heads each month once", () => {
    const months = markdown.match(/^## .+$/gm) ?? [];
    expect(new Set(months).size).toBe(months.length);
  });
});
