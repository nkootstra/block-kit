/**
 * The emoji images the package draws. It loads them from jsDelivr, which serves npm packages as they
 * are, so the tools take the same files from the installed emoji-datasource-apple and -google and
 * need no CDN, which now and then refuses one.
 */
import { dirname, join } from "node:path";

/** Each image set's folder and the version installed. */
const SETS = Object.fromEntries(
  ["apple", "google"].map((set) => {
    const manifest = require.resolve(`emoji-datasource-${set}/package.json`);
    const { version } = require(manifest) as { version: string };
    return [set, { folder: dirname(manifest), version }];
  }),
);

/**
 * The installed file of an emoji image, by its URL (packages/block-kit/src/emoji/lookup.ts), or
 * undefined for any other URL, another version of the set included.
 */
export function emojiFile(url: string): string | undefined {
  const [, name = "", version, file = ""] =
    /^https:\/\/cdn\.jsdelivr\.net\/npm\/emoji-datasource-(apple|google)@([\d.]+)\/img\/\1\/64\/([0-9a-f-]+\.png)$/.exec(
      url,
    ) ?? [];
  const set = SETS[name];
  return set?.version === version && set ? join(set.folder, "img", name, "64", file) : undefined;
}
