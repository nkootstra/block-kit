import { describe, expect, it } from "bun:test";
import { PROFILE, parseCaptureArgs } from "./args";

describe("parseCaptureArgs", () => {
  it("takes prefixes and defaults to resuming, not importing and the git-ignored profile", () => {
    expect(parseCaptureArgs(["message/approval", "catalog/"])).toEqual({
      prefixes: ["message/approval", "catalog/"],
      fresh: false,
      import: false,
      export: false,
      unattended: false,
      profile: PROFILE,
      signInTimeout: 15 * 60_000,
      retries: 3,
      stallTimeout: 5 * 60_000,
      markupOnly: false,
      base: "http://localhost:5180",
    });
    expect(PROFILE).toEndWith("tools/visual/.auth/chromium");
  });

  it("reads the flags and options", () => {
    const args = parseCaptureArgs([
      "message/approval",
      "--fresh",
      "--import",
      "--unattended",
      "--profile=/tmp/p",
      "--sign-in-timeout=2",
      "--retries=0",
      "--stall-timeout=1",
    ]);
    expect(args).toMatchObject({
      fresh: true,
      import: true,
      unattended: true,
      stallTimeout: 60_000,
      profile: "/tmp/p",
      signInTimeout: 120_000,
      retries: 0,
    });
  });

  it("never imports unless asked, so a capture can't overwrite what drift.ts hasn't checked", () => {
    expect(parseCaptureArgs(["--all"]).import).toBe(false);
    expect(parseCaptureArgs(["--all", "--no-import"]).import).toBe(false);
    expect(parseCaptureArgs(["--all", "--import"]).import).toBe(true);
    expect(() => parseCaptureArgs(["--all", "--import", "--no-import"])).toThrow("not both");
  });

  it("checks pixels unless --markup-only asks for the markup report alone", () => {
    expect(parseCaptureArgs(["--all"]).markupOnly).toBe(false);
    expect(parseCaptureArgs(["--all", "--markup-only"]).markupOnly).toBe(true);
    expect(parseCaptureArgs(["--all", "--base=http://localhost:5181"]).base).toBe(
      "http://localhost:5181",
    );
    expect(() => parseCaptureArgs(["--all", "--markup-only", "--base=http://x"])).toThrow(
      "--base renders ours for the pixel check: drop --markup-only or --base",
    );
  });

  it("--export takes no prefixes and nothing that captures", () => {
    expect(parseCaptureArgs(["--export"])).toMatchObject({
      export: true,
      prefixes: [],
    });
    expect(parseCaptureArgs(["--export", "--profile=/tmp/p"]).profile).toBe("/tmp/p");
    for (const other of [
      "--all",
      "message/",
      "--fresh",
      "--import",
      "--unattended",
      "--markup-only",
      "--base=http://localhost:5181",
    ])
      expect(() => parseCaptureArgs(["--export", other])).toThrow("--export only writes");
  });

  it("captures everything only when asked to with --all", () => {
    expect(parseCaptureArgs(["--all"]).prefixes).toEqual([]);
    expect(() => parseCaptureArgs([])).toThrow("name what to capture");
    expect(() => parseCaptureArgs(["--all", "catalog/"])).toThrow("drop the prefixes");
  });

  it("refuses an unknown option rather than taking it for a prefix", () => {
    expect(() => parseCaptureArgs(["message/approval", "--fersh"])).toThrow(
      "--fersh: unknown option",
    );
    expect(() => parseCaptureArgs(["x", "--retries=-1"])).toThrow("expected 0 or more");
    expect(() => parseCaptureArgs(["x", "--retries=two"])).toThrow("expected a number");
  });
});
