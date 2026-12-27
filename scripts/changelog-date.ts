/**
 * Dates the docs' /changelog page with the newest release. Blume dates every page from its last
 * commit, and the changelog page's own text rarely changes while the releases it lists do, so its
 * "Last updated" footer and sitemap <lastmod> fell weeks behind (docs audit, 2026-11-21). A page's
 * `lastModified` frontmatter wins over the commit date, so CI writes the newest release's date
 * there before it builds the docs for a deploy. Nothing is committed.
 *
 * The date is the day GitHub published the release, in UTC, as the page's own list has it. The tag
 * only knows its commit's date, which can be a day earlier.
 *
 *   bun scripts/changelog-date.ts
 */
import { $ } from "bun";
import { join } from "node:path";

const PAGE = join(import.meta.dir, "../apps/docs/docs/changelog/index.mdx");
const RELEASE = /^v(\d+)\.(\d+)\.(\d+)$/;

/** The page with `lastModified: <date>` in its frontmatter, replacing one already there. */
export function stampLastModified(page: string, date: string): string {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(page);
  if (!match) throw new Error("the changelog page has no frontmatter to date");
  const fields = match[1]!.split("\n").filter((line) => !line.startsWith("lastModified:"));
  return `---\n${[...fields, `lastModified: ${date}`].join("\n")}\n---\n${page.slice(match[0].length)}`;
}

/** A release as `gh release list --json tagName,publishedAt` gives it. */
interface Release {
  tagName: string;
  publishedAt: string;
}

/** The release with the highest `vX.Y.Z`, and the day it was published in UTC. */
export function newestRelease(published: Release[]): { tag: string; date: string } | undefined {
  const releases = published
    .flatMap(({ tagName: tag, publishedAt }) => {
      const version = RELEASE.exec(tag);
      return version ? [{ tag, publishedAt, version: version.slice(1).map(Number) }] : [];
    })
    .toSorted((a, b) => {
      for (let i = 0; i < 3; i++)
        if (a.version[i] !== b.version[i]) return b.version[i]! - a.version[i]!;
      return 0;
    });
  const newest = releases[0];
  return (
    newest && { tag: newest.tag, date: new Date(newest.publishedAt).toISOString().slice(0, 10) }
  );
}

if (import.meta.main) {
  let published: Release[];
  try {
    published =
      await $`gh release list --exclude-drafts --exclude-pre-releases --limit 100 --json tagName,publishedAt`.json();
  } catch (error) {
    // What `gh` said, or why its answer couldn't be read. `.json()` keeps it out of the log.
    console.log(error instanceof $.ShellError ? error.stderr.toString().trim() : String(error));
    console.log(
      "::error::Couldn't read the releases from GitHub, so nothing was deployed. Run the deploy again.",
    );
    process.exit(1);
  }
  const newest = newestRelease(published);
  if (!newest) {
    console.log("No releases; the changelog page keeps its commit date.");
  } else {
    await Bun.write(PAGE, stampLastModified(await Bun.file(PAGE).text(), newest.date));
    console.log(`Dated the changelog page ${newest.date}, from ${newest.tag}.`);
  }
}
