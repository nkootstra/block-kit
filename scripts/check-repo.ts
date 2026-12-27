/**
 * Repository rules a script can check:
 *
 *   bun scripts/check-repo.ts
 *
 * - every `package.json` version is `0.0.0` (the release's git tag is the only source), and no doc
 *   pins a version of the package;
 * - `packages/block-kit/LICENSE` is a copy of the root `LICENSE`;
 * - `packages/block-kit/README.md` (the npm page) repeats the install and entry-point sections of
 *   `docs/README.md`, and that table lists the package's `exports`;
 * - relative links in the repository's Markdown resolve;
 * - the commit-subject pattern in the two workflows is the one in `commit-rules.ts`, and the PR
 *   template still has the sections `pr-template.yml` requires;
 * - the docs site names every component, hook and function each entry point exports, every
 *   `BlockKitProvider` prop and every resolver, so a new one can't ship undocumented;
 * - the interfaces on the Payloads page are the package's own declarations;
 * - nothing that looks like a real Slack ID, a Slack token or a real email address is committed
 *   outside the reference snapshots, which `references:check` covers.
 *
 * Every problem names the file and says what to do instead.
 */
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PATTERN_SOURCE, TYPES } from "./commit-rules";

const ROOT = resolve(import.meta.dir, "..");

export interface Problem {
  file: string;
  message: string;
}

/** Files, by repo-relative path, as text. */
export type Sources = Map<string, string>;

export function checkVersions(sources: Sources): Problem[] {
  const problems: Problem[] = [];
  for (const [file, text] of sources) {
    if (file.endsWith("package.json")) {
      const version = (JSON.parse(text) as { version?: string }).version;
      if (version !== undefined && version !== "0.0.0") {
        problems.push({
          file,
          message: `version is ${version}: keep it 0.0.0, the release stamps the version from its git tag`,
        });
      }
    } else if (/\.(md|mdx)$/.test(file)) {
      const pinned = /@nkootstra\/block-kit@(\d[\w.-]*)/.exec(text);
      if (pinned) {
        problems.push({
          file,
          message: `pins @nkootstra/block-kit@${pinned[1]}: docs say "latest", never a version`,
        });
      }
    }
  }
  return problems;
}

/** A `## heading` section of a Markdown file, up to the next `## ` heading. */
export function section(markdown: string, heading: string): string | undefined {
  const lines = markdown.split("\n");
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) return undefined;
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  return lines
    .slice(start, end === -1 ? undefined : end)
    .join("\n")
    .trim();
}

const SHARED_SECTIONS = ["Install", "Entry points"];

export function checkReadmes(
  repoReadme: string,
  npmReadme: string,
  exports: Record<string, unknown>,
): Problem[] {
  const problems: Problem[] = [];
  for (const heading of SHARED_SECTIONS) {
    const ours = section(repoReadme, heading);
    if (ours === undefined) {
      problems.push({ file: "docs/README.md", message: `has no "## ${heading}" section` });
    } else if (ours !== section(npmReadme, heading)) {
      problems.push({
        file: "packages/block-kit/README.md",
        message: `"## ${heading}" differs from docs/README.md: the npm page repeats that section, change them together`,
      });
    }
  }
  const table = section(repoReadme, "Entry points") ?? "";
  const listed = new Set(
    [...table.matchAll(/^\| `(@nkootstra\/block-kit[^`]*)`/gm)].map((m) => m[1]),
  );
  const exported = new Set(
    Object.keys(exports)
      .filter((key) => key !== "./package.json")
      .map((key) => `@nkootstra/block-kit${key.slice(1)}`),
  );
  for (const entry of exported) {
    if (!listed.has(entry)) {
      problems.push({
        file: "docs/README.md",
        message: `"## Entry points" doesn't list ${entry}, which packages/block-kit/package.json exports`,
      });
    }
  }
  for (const entry of listed) {
    if (!exported.has(entry!)) {
      problems.push({
        file: "docs/README.md",
        message: `"## Entry points" lists ${entry}, which packages/block-kit/package.json doesn't export`,
      });
    }
  }
  return problems;
}

/** Relative link targets in a Markdown file, without their `#fragment`. */
export function relativeLinks(markdown: string): string[] {
  const prose = markdown.replace(/^(```|~~~)[\s\S]*?^\1/gm, "");
  const links: string[] = [];
  for (const match of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = match[1]!.split("#")[0]!;
    if (target === "" || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("/")) continue;
    links.push(target);
  }
  return links;
}

export function checkLinks(sources: Sources, exists: (path: string) => boolean): Problem[] {
  const problems: Problem[] = [];
  for (const [file, text] of sources) {
    if (!file.endsWith(".md")) continue;
    for (const target of relativeLinks(text)) {
      const path = join(dirname(file), decodeURIComponent(target));
      if (!exists(path)) {
        problems.push({ file, message: `links to ${target}, which doesn't exist` });
      }
    }
  }
  return problems;
}

export function checkWorkflows(sources: Sources): Problem[] {
  const problems: Problem[] = [];
  for (const file of [
    ".github/workflows/conventional-commits.yml",
    ".github/workflows/pr-title.yml",
  ]) {
    const text = sources.get(file);
    if (text === undefined) continue;
    const types = /TYPES='([^']*)'/.exec(text)?.[1];
    const pattern = /PATTERN="([^\n]*)"\n/.exec(text)?.[1];
    if (types !== TYPES.join("|")) {
      problems.push({ file, message: `TYPES differs from scripts/commit-rules.ts` });
    }
    // The workflow writes the pattern for bash: `$TYPES` interpolated, `$` escaped.
    const expected = PATTERN_SOURCE.replace(TYPES.join("|"), "$TYPES").replace(/\$$/, "\\$");
    if (pattern !== expected) {
      problems.push({ file, message: `PATTERN differs from scripts/commit-rules.ts` });
    }
  }
  const template = sources.get(".github/pull_request_template.md");
  const required = sources.get(".github/workflows/pr-template.yml");
  if (template !== undefined && required !== undefined) {
    const headers = /REQUIRED_HEADERS=\(\n([\s\S]*?)\n\s*\)/.exec(required)?.[1] ?? "";
    for (const match of headers.matchAll(/"(## [^"]+)"/g)) {
      if (!template.split("\n").includes(match[1]!)) {
        problems.push({
          file: ".github/pull_request_template.md",
          message: `has no "${match[1]}" section, which pr-template.yml requires`,
        });
      }
    }
  }
  return problems;
}

/** Anything shaped like a Slack ID: a type letter, then 8 to 11 capitals and digits. */
const SLACK_ID_SHAPE = /\b[UWCDGTEFBAS][A-Z0-9]{8,11}\b/g;

/**
 * A Slack ID as Slack generates them: a type letter, then eight to eleven characters mixing digits
 * and letters (`U07QX2M9KLB`, and the older `U024BE7LH` and `UEJ7D3K4N`). Placeholders don't look
 * like that: all digits (`U0123456789`), a word (`C0RELEASES`, also in a constant such as
 * `SHASUMS256`), a repeated letter (`U0ZZZZZZZZZ`) or `EXAMPLE` (`T0EXAMPLE01`).
 */
export function isRealSlackId(id: string): boolean {
  if (!/^[UWCDGTEFBAS][A-Z0-9]{8,11}$/.test(id) || id.includes("EXAMPLE")) return false;
  const rest = id.slice(1);
  if (/[A-Z]{6}/.test(rest)) return false;
  const digits = rest.replace(/\D/g, "").length;
  const letters = new Set(rest.replace(/[^A-Z]/g, "")).size;
  return digits >= 2 && letters >= 3;
}

const PLACEHOLDER_EMAIL = /@(([\w-]+\.)*example\.(com|org|net)|[\w.-]+\.(example|test|invalid))$/i;

/** An SSH remote (`git@github.com:owner/repo`) and GitHub's privacy addresses name nobody. */
const NOT_A_MAILBOX = /^git@|@users\.noreply\.github\.com$/i;

/** Where a real-looking value is the point of the file. `file` is a prefix. */
const PRIVATE_DATA_ALLOWED: { file: string; value: RegExp; why: string }[] = [
  { file: "CODE_OF_CONDUCT.md", value: /@/, why: "the maintainer's contact address" },
  { file: "SECURITY.md", value: /@/, why: "the maintainer's contact address" },
  { file: "tools/visual/src/redact", value: /.*/, why: "the redaction names what it redacts" },
  {
    file: "fixtures/extra/section/domain-endings.json",
    value: /^name@example\.(app|dev|md|nl|notatld|zip)$/,
    why: "made-up addresses at endings Slack links and doesn't",
  },
  {
    file: "fixtures/extra/section/domain-edges.json",
    // `\nuser@` in JSON reads as `nuser@`.
    value: /^n?user@(example\.nl|sub\.example\.co\.uk)$/,
    why: "made-up addresses at hosts of all shapes",
  },
  {
    file: "fixtures/extra/section/domain-edges-more.json",
    value: /^n?user@(example\.(dev|md|com\.dev|com\.nl)|ex-ample\.com|[1e]\.com|x\.nl)$/,
    why: "made-up addresses at hosts of all shapes",
  },
  {
    file: "fixtures/extra/section/email-endings.json",
    value: /^a@b\.[a-z-]+$/,
    why: "one made-up address for every ending",
  },
  {
    file: "packages/block-kit/src/interactivity/sign.test.ts",
    value: /^(T1DC2JH3J|G8PSS9T3V)$/,
    why: "Slack's published signing example, which the signature is computed over",
  },
  {
    file: "tools/visual/src/samples.test.ts",
    value: /^(T024BE7LD|F07ABCDEF12)$/,
    why: "the file URL in Slack's API reference",
  },
  { file: "scripts/check-repo", value: /.*/, why: "this check and its own cases" },
  { file: "scripts/commit-rules", value: /.*/, why: "the trailers the hook refuses" },
  { file: "packages/block-kit/src/parser/parse.test.ts", value: /^a@b\.co$/, why: "a mailto link" },
  {
    file: "packages/block-kit/src/elements/TextInput.test.tsx",
    value: /^x@y\.z$/,
    why: "typed text",
  },
];

export function checkPrivateData(sources: Sources): Problem[] {
  const problems: Problem[] = [];
  const add = (file: string, value: string, message: string) => {
    if (PRIVATE_DATA_ALLOWED.some((a) => file.startsWith(a.file) && a.value.test(value))) return;
    problems.push({ file, message });
  };
  for (const [file, text] of sources) {
    for (const id of new Set(text.match(SLACK_ID_SHAPE))) {
      if (isRealSlackId(id)) {
        add(
          file,
          id,
          `${id} looks like a real Slack ID: use a placeholder such as ${id[0]}0123456789`,
        );
      }
    }
    for (const token of new Set(text.match(/\bxox[a-z]-\d{6,}-[A-Za-z0-9-]+/g))) {
      add(
        file,
        token,
        `${token.slice(0, 12)}… looks like a real Slack token: revoke it, and use xoxb-block-kit-canary`,
      );
    }
    for (const email of new Set(
      text.match(/[\w.%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g),
    )) {
      if (PLACEHOLDER_EMAIL.test(email) || NOT_A_MAILBOX.test(email)) continue;
      // `pkg@1.2.3.patch`, `fixture@click.actions.json`: a file name, not an address.
      if (/\.(json|patch|html|md|ts|tsx|js|css|png)$/.test(email)) continue;
      add(file, email, `${email} looks like a real email address: use name@example.com`);
    }
  }
  return problems;
}

/** Names an `export { … }` list gives values (not types) in a module's source. */
export function valueExports(source: string): string[] {
  const names: string[] = [];
  for (const match of source.matchAll(/export\s+(type\s+)?\{([^}]*)\}/g)) {
    if (match[1]) continue;
    for (const part of match[2]!.split(",")) {
      const name = part.trim();
      if (name === "" || name.startsWith("type ")) continue;
      names.push(name.split(/\s+as\s+/).pop()!);
    }
  }
  const declared =
    /^export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|class|enum)\s+(\w+)/gm;
  for (const match of source.matchAll(declared)) names.push(match[1]!);
  return names;
}

/** The members of `export interface <name> { … }`. */
export function interfaceMembers(source: string, name: string): string[] {
  const body = new RegExp(`^export interface ${name} \\{\\n([\\s\\S]*?)^\\}`, "m").exec(
    source,
  )?.[1];
  return [...(body ?? "").matchAll(/^  (\w+)\??:/gm)].map((m) => m[1]!);
}

/**
 * What the docs site has to name: `docs` is every page's text. A resolver counts when a page writes
 * `resolvers.<name>` or shows it as a property (`<name>: (id) =>`, `<name>: {` in a type table),
 * since `app` or `user` alone, or "the app (if any)", is prose.
 */
export function checkDocsCoverage(
  entries: string[],
  context: string,
  docs: string,
  known: readonly string[] = [],
): Problem[] {
  const file = "apps/docs/docs";
  const missing = (pattern: string, flags = "") => !new RegExp(pattern, flags).test(docs);
  const problems: Problem[] = [];
  const exported = new Set(entries.flatMap((entry) => valueExports(entry)));
  for (const name of known) {
    if (!exported.has(name)) {
      problems.push({
        file: "scripts/check-repo.ts",
        message: `${name} is no longer exported: remove it from KNOWN_UNDOCUMENTED`,
      });
    }
  }
  for (const name of exported) {
    const undocumented = missing(`\\b${name}\\b`);
    if (undocumented && !known.includes(name)) {
      problems.push({ file, message: `no page mentions ${name}, which the package exports` });
    } else if (!undocumented && known.includes(name)) {
      problems.push({
        file: "scripts/check-repo.ts",
        message: `${name} is documented now: remove it from KNOWN_UNDOCUMENTED`,
      });
    }
  }
  for (const prop of interfaceMembers(context, "BlockKitProviderProps")) {
    if (missing(`\\b${prop}\\b`)) {
      problems.push({ file, message: `no page mentions the BlockKitProvider prop ${prop}` });
    }
  }
  for (const resolver of interfaceMembers(context, "Resolvers")) {
    if (missing(`\\bresolvers\\.${resolver}\\b|^\\s*${resolver}: [({]`, "m")) {
      problems.push({
        file,
        message: `no page documents resolvers.${resolver}: write it as \`resolvers.${resolver}\``,
      });
    }
  }
  return problems;
}

/** The page that shows the payload builders' types in full. Other pages may shorten one. */
const TYPES_PAGE = "apps/docs/docs/reference/payloads.mdx";

/** The interfaces a file declares, each as written from `interface` to its closing brace, by name. */
function interfaces(text: string, prefix = ""): Map<string, string> {
  const found = text.matchAll(
    new RegExp(`^${prefix}(interface (\\w+)[^{\\n]*\\{\\n[\\s\\S]*?^\\})`, "gm"),
  );
  return new Map([...found].map((m) => [m[2]!, m[1]!]));
}

/**
 * The Payloads page shows each interface as the package declares it, so its types and optional
 * fields can't go stale. One the package no longer declares, or not as an interface, is a problem too.
 */
export function checkDocsTypes(sources: Sources): Problem[] {
  const declared = new Map(
    TYPE_SOURCES.flatMap((file) => [...interfaces(sources.get(file) ?? "", "export ")]),
  );
  return [...interfaces(sources.get(TYPES_PAGE) ?? "")].flatMap(([name, shown]) =>
    declared.get(name) === shown
      ? []
      : [
          {
            file: TYPES_PAGE,
            message: `interface ${name} isn't what the package declares: copy it from its source`,
          },
        ],
  );
}

/** Where the package declares what its payload builders take and return. */
const TYPE_SOURCES = ["packages/block-kit/src/payloads.ts", "packages/block-kit/src/context.tsx"];

/** The source of each entry point in the package's `exports` (tsdown.config.ts). */
const ENTRIES = [
  "packages/block-kit/src/index.ts",
  "packages/block-kit/src/parser/index.ts",
  "packages/block-kit/src/transport.ts",
  "packages/block-kit/src/interactivity/index.ts",
  "packages/block-kit/src/web-api/index.ts",
  "packages/block-kit/src/testing/index.ts",
];

/**
 * Exports no docs page mentions yet. The check fails on a new one, and on one listed here once a
 * page does mention it, so the list only shrinks.
 */
const KNOWN_UNDOCUMENTED: string[] = [];

/** The files these checks compare; one that's renamed or deleted would otherwise pass unchecked. */
const REQUIRED = [
  ".github/workflows/conventional-commits.yml",
  ".github/workflows/pr-title.yml",
  ".github/workflows/pr-template.yml",
  ".github/pull_request_template.md",
  "docs/README.md",
  "packages/block-kit/README.md",
  "packages/block-kit/package.json",
  ...ENTRIES,
  "packages/block-kit/src/context.tsx",
  "packages/block-kit/src/payloads.ts",
  TYPES_PAGE,
];

const TEXT = /\.(md|mdx|json|jsonc|ts|tsx|js|mjs|css|astro|yml|yaml|html|txt|sh)$/;
const SKIP = /\.reference\.html(\.br)?$|(^|\/)(node_modules|dist|\.turbo|\.blume|\.astro|\.next)\//;

export async function readSources(): Promise<Sources> {
  const listed = await Bun.$`git ls-files --cached --others --exclude-standard`.cwd(ROOT).text();
  const sources: Sources = new Map();
  for (const file of listed.split("\n")) {
    if (!TEXT.test(file) || SKIP.test(file) || !existsSync(join(ROOT, file))) continue;
    sources.set(file, await Bun.file(join(ROOT, file)).text());
  }
  return sources;
}

export async function checkRepo(sources: Sources): Promise<Problem[]> {
  const problems = [
    ...REQUIRED.filter((file) => !sources.has(file)).map((file) => ({
      file,
      message: "is gone, and this check reads it: update scripts/check-repo.ts with it",
    })),
    ...checkVersions(sources),
    ...checkLinks(sources, (path) => existsSync(join(ROOT, path))),
    ...checkWorkflows(sources),
    ...checkPrivateData(sources),
  ];
  const repoReadme = sources.get("docs/README.md");
  const npmReadme = sources.get("packages/block-kit/README.md");
  const manifest = sources.get("packages/block-kit/package.json");
  if (repoReadme !== undefined && npmReadme !== undefined && manifest !== undefined) {
    problems.push(
      ...checkReadmes(
        repoReadme,
        npmReadme,
        (JSON.parse(manifest) as { exports: Record<string, unknown> }).exports,
      ),
    );
  }
  const entries = ENTRIES.map((file) => sources.get(file) ?? "");
  if (manifest !== undefined) {
    const { exports } = JSON.parse(manifest) as { exports: Record<string, string> };
    const scripts = Object.values(exports).filter((target) => target.endsWith(".js"));
    if (scripts.length !== ENTRIES.length) {
      problems.push({
        file: "scripts/check-repo.ts",
        message: `ENTRIES lists ${ENTRIES.length} entry points, the package exports ${scripts.length}: list the source of each`,
      });
    }
  }
  const context = sources.get("packages/block-kit/src/context.tsx");
  if (context !== undefined) {
    const pages = [...sources].filter(([file]) => /^apps\/docs\/docs\/.*\.mdx$/.test(file));
    const docs = pages.map(([, text]) => text).join("\n");
    problems.push(...checkDocsCoverage(entries, context, docs, KNOWN_UNDOCUMENTED));
  }
  problems.push(...checkDocsTypes(sources));
  const license = Bun.file(join(ROOT, "LICENSE"));
  const copy = Bun.file(join(ROOT, "packages/block-kit/LICENSE"));
  if (!(await copy.exists()) || (await copy.text()) !== (await license.text())) {
    problems.push({
      file: "packages/block-kit/LICENSE",
      message: "isn't a copy of the root LICENSE: cp LICENSE packages/block-kit/LICENSE",
    });
  }
  return problems;
}

if (import.meta.main) {
  const problems = await checkRepo(await readSources());
  if (problems.length > 0) {
    console.error(
      `Repository rules broken:\n  ${problems.map((p) => `${p.file}: ${p.message}`).join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log("Versions, READMEs, links, workflows, docs coverage and placeholders are in order.");
}
