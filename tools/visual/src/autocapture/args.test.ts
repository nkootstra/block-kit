import { describe, expect, it } from "bun:test";
import { PROFILE, parseCaptureArgs } from "./args";

describe("parseCaptureArgs", () => {
  it("takes prefixes and defaults to resuming, importing and the git-ignored profile", () => {
    expect(parseCaptureArgs(["message/approval", "catalog/"])).toEqual({
      prefixes: ["message/approval", "catalog/"],
      fresh: false,
      import: true,
      unattended: false,
      profile: PROFILE,
      signInTimeout: 15 * 60_000,
      retries: 3,
    });
    expect(PROFILE).toEndWith("tools/visual/.auth/chromium");
  });

  it("reads the flags and options", () => {
    const args = parseCaptureArgs([
      "message/approval",
      "--fresh",
      "--no-import",
      "--unattended",
      "--profile=/tmp/p",
      "--sign-in-timeout=2",
      "--retries=0",
    ]);
    expect(args).toMatchObject({
      fresh: true,
      import: false,
      unattended: true,
      profile: "/tmp/p",
      signInTimeout: 120_000,
      retries: 0,
    });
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
