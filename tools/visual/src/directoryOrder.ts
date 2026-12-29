/**
 * The directory a reference's open list shows. Slack lists the Builder workspace's members and
 * channels by the workspace's recent activity, and redaction numbers them in the order they appear
 * ("channel-one" is whichever channel came first), so the order, which channels are private and
 * which members are apps or agents change between capture sessions. They're input, like the
 * names, and the render lists its placeholder directory the same way.
 * Takes each option's text, whether it shows a lock and, for a member, what its row shows; returns
 * the redacted names in order: a private channel's as `channel-one:private`, a member's with flags
 * after it, `User Two:badge=AGENT:presence=active` (`you` marks the signed-in one, `real` a full
 * name after the presence icon).
 */
export interface DirectoryRow {
  text: string;
  locked: boolean;
  /** What a member's row shows, when it's a member's. */
  member?: {
    you: boolean;
    badge?: string;
    real: boolean;
    presence?: "active" | "away" | "dnd" | "away_dnd" | "slackbot";
  };
}

export function directoryOrder(options: DirectoryRow[]): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const { text, locked, member } of options) {
    const name = /^\s*(User (?:[A-Z][a-z]+|\d+)|channel-(?:[a-z]+|\d+))/.exec(text)?.[1];
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const flags: string[] = [];
    if (locked && name.startsWith("channel-")) flags.push("private");
    if (member) {
      if (member.you) flags.push("you");
      if (member.badge) flags.push(`badge=${member.badge}`);
      if (member.real) flags.push("real");
      if (member.presence) flags.push(`presence=${member.presence}`);
    }
    names.push([name, ...flags].join(":"));
  }
  return names;
}
