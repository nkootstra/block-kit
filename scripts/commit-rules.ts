/**
 * The rules a commit message follows, checked where the commit is made:
 *
 *   bun scripts/commit-rules.ts <file holding the message>
 *
 * `.githooks/commit-msg` runs it (`bun install` points git at `.githooks` unless you already have
 * hooks, see install-hooks.ts), so a wrong subject or an AI attribution trailer is refused before
 * the commit exists. The pull request workflows check the
 * same rules again: `conventional-commits.yml` and `pr-title.yml` carry this pattern for bash, and
 * `check-repo.ts` fails when they drift from it.
 */
export const TYPES = [
  "feat",
  "fix",
  "perf",
  "refactor",
  "test",
  "docs",
  "chore",
  "ci",
  "build",
  "revert",
] as const;

export const PATTERN_SOURCE = `^(${TYPES.join("|")})\\([a-z0-9][a-z0-9-]*\\)!?: [^[:space:]].*$`;

const SUBJECT = new RegExp(`^(${TYPES.join("|")})\\([a-z0-9][a-z0-9-]*\\)!?: \\S.*$`);

/**
 * Subjects git writes itself. The pull request check skips merges only: a `fixup!` or `squash!`
 * commit is fine to make, and has to be squashed away before it's pushed.
 */
const GENERATED = /^(Merge |fixup! |squash! |amend! )/;

const AI_TRAILER = /^(claude-session|codex-session|chatgpt-session):/im;
const AI_MARKER =
  /Generated with \[Claude Code\]|🤖 Generated with|^Generated with .* via |Compound_Engineering|compound-engineering-plugin/m;
/** Bots that may co-author, as in ai-attribution.yml's ALLOWED_BOTS. */
const BOT_COAUTHOR =
  /^co-authored-by:(?!\s*dependabot\[bot\]).*(\[bot\]|<noreply@(?!github\.com)[^>]*>)/im;

export function checkMessage(message: string): string[] {
  // Git drops comment lines and everything under the scissors line of `commit -v`.
  const body = message
    .split(/^# -+ >8 -+\n/m)[0]!
    .split("\n")
    .filter((line) => !line.startsWith("#"))
    .join("\n")
    .trim();
  const subject = body.split("\n")[0] ?? "";
  const problems: string[] = [];
  if (!GENERATED.test(subject) && !SUBJECT.test(subject)) {
    problems.push(
      `The subject "${subject}" isn't type(scope): subject.\n` +
        `  Types: ${TYPES.join(", ")}. The scope is required, any lowercase word; add ! after it for a breaking change.\n` +
        `  Example: fix(select): keep the chosen option after a re-render`,
    );
  }
  if (AI_TRAILER.test(body) || AI_MARKER.test(body) || BOT_COAUTHOR.test(body)) {
    problems.push(
      "The message carries AI attribution (a bot Co-authored-by trailer, a session trailer or a\n" +
        '  "Generated with …" footer). Attribution is for people: remove it.',
    );
  }
  return problems;
}

if (import.meta.main) {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: bun scripts/commit-rules.ts <commit message file>");
    process.exit(2);
  }
  const problems = checkMessage(await Bun.file(file).text());
  if (problems.length > 0) {
    console.error(`Commit refused:\n\n${problems.join("\n\n")}\n`);
    process.exit(1);
  }
}
