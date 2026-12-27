import { describe, expect, it, onTestFinished } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { newestRelease, stampLastModified } from "./changelog-date";

const PAGE = `---
title: Changelog
description: What changed.
mode: center
---

Every release.
`;

describe("stampLastModified", () => {
  it("dates the changelog page with the newest release", () => {
    expect(stampLastModified(PAGE, "2026-11-18")).toBe(`---
title: Changelog
description: What changed.
mode: center
lastModified: 2026-11-18
---

Every release.
`);
  });

  it("replaces a date already there", () => {
    const stamped = stampLastModified(stampLastModified(PAGE, "2026-10-01"), "2026-11-18");
    expect(stamped.match(/lastModified: .*/g)).toEqual(["lastModified: 2026-11-18"]);
  });

  it("refuses a page without frontmatter", () => {
    expect(() => stampLastModified("# Changelog\n", "2026-11-18")).toThrow(/frontmatter/);
  });
});

describe("newestRelease", () => {
  it("takes the day a release was published, in UTC, as the changelog lists it", () => {
    expect(newestRelease([{ tagName: "v0.13.0", publishedAt: "2026-12-27T06:38:09Z" }])).toEqual({
      tag: "v0.13.0",
      date: "2026-12-27",
    });
  });

  it("picks the highest version, not the latest published", () => {
    expect(
      newestRelease([
        { tagName: "v0.8.8", publishedAt: "2026-11-22T10:00:00Z" },
        { tagName: "v0.10.0", publishedAt: "2026-11-20T09:00:00Z" },
        { tagName: "v0.9.1", publishedAt: "2026-11-21T09:00:00Z" },
        { tagName: "not-a-release", publishedAt: "2026-11-23T09:00:00Z" },
      ]),
    ).toEqual({ tag: "v0.10.0", date: "2026-11-20" });
    expect(newestRelease([])).toBeUndefined();
  });
});

describe("changelog-date.ts", () => {
  it.each([
    ["gh fails", "echo 'HTTP 502: Bad Gateway' >&2; exit 1", "HTTP 502: Bad Gateway"],
    ["gh answers with something else", "echo '<html>'", "SyntaxError"],
  ])("stops the deploy and says why when %s", (_, script, reason) => {
    const bin = mkdtempSync(join(tmpdir(), "changelog-date-"));
    onTestFinished(() => rmSync(bin, { recursive: true, force: true }));
    writeFileSync(join(bin, "gh"), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    const { exitCode, stdout } = Bun.spawnSync(
      [process.execPath, join(import.meta.dir, "changelog-date.ts")],
      { env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` } },
    );
    expect(stdout.toString()).toContain(reason);
    expect(stdout.toString()).toContain("::error::Couldn't read the releases from GitHub");
    expect(exitCode).toBe(1);
  });
});
