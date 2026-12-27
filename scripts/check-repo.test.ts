import { describe, expect, it } from "bun:test";
import {
  checkDocsCoverage,
  checkDocsTypes,
  checkLinks,
  checkPrivateData,
  checkReadmes,
  checkRepo,
  checkVersions,
  checkWorkflows,
  isRealSlackId,
  readSources,
  relativeLinks,
  section,
} from "./check-repo";

const files = (entries: Record<string, string>) => new Map(Object.entries(entries));

describe("checkVersions", () => {
  it("refuses a hand-written version", () => {
    expect(checkVersions(files({ "packages/x/package.json": '{"version":"1.2.0"}' }))).toHaveLength(
      1,
    );
    expect(
      checkVersions(files({ "package.json": "{}", "a/package.json": '{"version":"0.0.0"}' })),
    ).toEqual([]);
  });

  it("refuses a doc that pins the package", () => {
    expect(checkVersions(files({ "a.mdx": "bun add @nkootstra/block-kit@0.9.1" }))).toHaveLength(1);
    expect(checkVersions(files({ "a.mdx": "bun add @nkootstra/block-kit@latest" }))).toEqual([]);
  });
});

describe("checkReadmes", () => {
  const readme = (table: string) =>
    `# T\n\n## Install\n\nbun add\n\n## Entry points\n\n${table}\n\n## Other\n`;
  const table = "| `@nkootstra/block-kit` | a |\n| `@nkootstra/block-kit/server` | b |";
  const exports = { ".": "", "./server": "", "./package.json": "" };

  it("reads one section", () => {
    expect(section(readme(table), "Install")).toBe("## Install\n\nbun add");
  });

  it("passes when the npm page repeats both sections and the table lists the exports", () => {
    expect(checkReadmes(readme(table), `${readme(table)}more`, exports)).toEqual([]);
  });

  it("fails when the copies differ", () => {
    expect(checkReadmes(readme(table), readme(`${table}\n| x |`), exports)).toHaveLength(1);
  });

  it("fails on an export the table misses, and on a row nothing exports", () => {
    expect(checkReadmes(readme(table), readme(table), { ...exports, "./mrkdwn": "" })).toHaveLength(
      1,
    );
    expect(checkReadmes(readme(table), readme(table), { ".": "" })).toHaveLength(1);
  });
});

describe("checkLinks", () => {
  it("reads relative links, not URLs, anchors or code blocks", () => {
    expect(
      relativeLinks(
        "[a](../a.md#x) [b](https://b.dev) [c](#c) [m](mailto:a@example.com)\n```\n[d](d.md)\n```\n",
      ),
    ).toEqual(["../a.md"]);
  });

  it("fails on a link to a file that isn't there", () => {
    const sources = files({ "docs/README.md": "[a](../a.md) [b](b.md)" });
    expect(checkLinks(sources, (path) => path === "a.md")).toEqual([
      { file: "docs/README.md", message: "links to b.md, which doesn't exist" },
    ]);
  });
});

describe("checkWorkflows", () => {
  it("fails when a workflow's types drift from commit-rules.ts", () => {
    const workflow = `TYPES='feat|fix'\n          PATTERN="^($TYPES)\\([a-z0-9][a-z0-9-]*\\)!?: [^[:space:]].*\\$"\n`;
    expect(checkWorkflows(files({ ".github/workflows/pr-title.yml": workflow }))).toEqual([
      {
        file: ".github/workflows/pr-title.yml",
        message: "TYPES differs from scripts/commit-rules.ts",
      },
    ]);
  });

  it("fails when the template drops a section pr-template.yml requires", () => {
    const sources = files({
      ".github/workflows/pr-template.yml":
        'REQUIRED_HEADERS=(\n  "## Summary"\n  "## Checklist"\n)',
      ".github/pull_request_template.md": "## Summary\n",
    });
    expect(checkWorkflows(sources)).toHaveLength(1);
  });
});

describe("checkPrivateData", () => {
  it.each(["U07QX2M9KLB", "C06RT4PL8H2", "T024BE7LD9Q", "U024BE7LH", "UEJ7D3K4N", "W012A3CDE"])(
    "takes %s for a real Slack ID",
    (id) => {
      expect(isRealSlackId(id)).toBe(true);
    },
  );

  it.each([
    "U0123456789",
    "T00000000",
    "C0RELEASES",
    "U0ZZZZZZZZZ",
    "T0EXAMPLE01",
    "U0DEPLOYBOT",
    "SHASUMS256",
  ])("takes %s for a placeholder", (id) => {
    expect(isRealSlackId(id)).toBe(false);
  });

  it("refuses real-looking IDs, tokens and addresses in any file", () => {
    const sources = files({
      "fixtures/a.json": '{"user":"U07QX2M9KLB"}',
      // Put together here so the file itself holds nothing a secret scanner takes for a token.
      "apps/docs/docs/a.mdx": ["xoxb", "2048113456", "2048113499", "AbCdEfGhIjKlMnOpQrStUvWx"].join(
        "-",
      ),
      "packages/block-kit/src/a.test.tsx": "priya.raman@acme-corp.com",
    });
    expect(checkPrivateData(sources).map((p) => p.file)).toEqual([...sources.keys()]);
  });

  it("accepts placeholders and file names with an @", () => {
    const sources = files({
      "fixtures/a.json": "U0123456789 name@example.com ada@corp.example xoxb-block-kit-canary",
      "docs/README.md": "patches/blume@2.2.7.patch fixtures/button@click.actions.json react@18.3.1",
      "CONTRIBUTING.md":
        "git clone git@github.com:nkootstra/block-kit.git 1+ada@users.noreply.github.com",
    });
    expect(checkPrivateData(sources)).toEqual([]);
  });

  it.each([
    ["domain-endings.json", "name@example.dev", "name@acme-corp.com"],
    ["domain-edges.json", "user@sub.example.co.uk", "user@acme-corp.com"],
    ["domain-edges-more.json", "user@ex-ample.com", "user@acme-corp.com"],
    ["email-endings.json", "a@b.zip", "a@acme-corp.com"],
  ])("accepts the made-up addresses of %s, there only", (name, madeUp, real) => {
    const file = `fixtures/extra/section/${name}`;
    expect(checkPrivateData(files({ [file]: madeUp }))).toEqual([]);
    expect(checkPrivateData(files({ [file]: real }))).toHaveLength(1);
    expect(
      checkPrivateData(files({ "fixtures/extra/section/domain-extra.json": madeUp })),
    ).toHaveLength(1);
  });
});

describe("checkDocsCoverage", () => {
  const index =
    'export { Message, type MessageProps } from "./Message";\nexport type { Hidden } from "./x";\n';
  const context =
    "export interface Resolvers {\n  /** A user. */\n  user?: (id: string) => string;\n  app?: (id: string) => App;\n}\n" +
    "export interface BlockKitProviderProps {\n  children: ReactNode;\n  theme?: string;\n}\n";

  it("passes when the pages name every export, prop and resolver", () => {
    const docs = "<Message> children theme `resolvers.user` and\n    app: (id) => icon";
    expect(checkDocsCoverage([index], context, docs)).toEqual([]);
  });

  it("fails on an undocumented export, prop or resolver, and ignores types", () => {
    const docs = "the app (if any) shows a user (the one signed in), with children";
    expect(checkDocsCoverage([index], context, docs).map((p) => p.message)).toEqual([
      "no page mentions Message, which the package exports",
      "no page mentions the BlockKitProvider prop theme",
      "no page documents resolvers.user: write it as `resolvers.user`",
      "no page documents resolvers.app: write it as `resolvers.app`",
    ]);
  });

  it("lets a known gap through, until a page mentions it", () => {
    const entry = 'export { encodeInteraction } from "./protocol";\n';
    expect(checkDocsCoverage([entry], "", "", ["encodeInteraction"])).toEqual([]);
    expect(checkDocsCoverage([entry], "", "", [])).toHaveLength(1);
    expect(checkDocsCoverage([""], "", "", ["encodeInteraction"])).toEqual([
      {
        file: "scripts/check-repo.ts",
        message: "encodeInteraction is no longer exported: remove it from KNOWN_UNDOCUMENTED",
      },
    ]);
    expect(
      checkDocsCoverage(["export async function send() {}\nexport const a = 1;\n"], "", "", []),
    ).toHaveLength(2);
    expect(checkDocsCoverage([entry], "", "call encodeInteraction", ["encodeInteraction"])).toEqual(
      [
        {
          file: "scripts/check-repo.ts",
          message: "encodeInteraction is documented now: remove it from KNOWN_UNDOCUMENTED",
        },
      ],
    );
  });
});

describe("checkDocsTypes", () => {
  const page = "apps/docs/docs/reference/payloads.mdx";
  const shown = "interface ViewLike {\n  /** Its ID. */\n  id?: string;\n  type: string;\n}";
  const problem = {
    file: page,
    message: "interface ViewLike isn't what the package declares: copy it from its source",
  };
  const check = (block: string, source = `/** A view. */\nexport ${shown}\n`, file = page) =>
    checkDocsTypes(
      files({
        "packages/block-kit/src/payloads.ts": source,
        [file]: `Text.\n\n\`\`\`ts\n${block}\n\`\`\`\n`,
      }),
    );

  it("passes when the page shows an interface as the package declares it", () => {
    expect(check(shown)).toEqual([]);
    const extended = shown.replace("ViewLike", "ViewLike extends Stored");
    expect(check(extended, `export ${extended}\n`)).toEqual([]);
  });

  it.each([
    ["misses a field", shown.replace("  type: string;\n", "")],
    ["extends another", shown.replace("ViewLike", "ViewLike extends Stored")],
    ["makes an optional field required", shown.replace("id?", "id")],
  ])("fails when the page %s", (_, block) => {
    expect(check(block)).toEqual([problem]);
  });

  it.each([
    ["extends another", `export ${shown.replace("ViewLike", "ViewLike extends Stored")}\n`],
    ["is a type now", "export type ViewLike = {\n  id?: string;\n  type: string;\n};\n"],
    ["is gone", ""],
  ])("fails when the package's declaration %s", (_, source) => {
    expect(check(shown, source)).toEqual([problem]);
  });

  it("lets another page shorten an interface", () => {
    expect(
      check("interface ViewLike {\n  type: string;\n}", undefined, "apps/docs/docs/a.mdx"),
    ).toEqual([]);
  });

  it("is one of the repository's checks", async () => {
    const sources = await readSources();
    sources.set(
      page,
      sources.get(page)!.replace(/^interface ViewLike \{\n/m, "$&  extra: string;\n"),
    );
    expect(await checkRepo(sources)).toEqual([problem]);
  });
});
