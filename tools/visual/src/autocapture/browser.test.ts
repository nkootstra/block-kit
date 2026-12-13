import { describe, expect, it } from "bun:test";
import { isBuilderUrl } from "./browser";

describe("isBuilderUrl", () => {
  it("is the Builder, under either path", () => {
    expect(isBuilderUrl("https://app.slack.com/block-kit-builder")).toBe(true);
    expect(isBuilderUrl("https://app.slack.com/block-kit-builder/T0000001#%7B%7D")).toBe(true);
    expect(isBuilderUrl("https://app.slack.com/gantry/block-kit-builder")).toBe(true);
  });

  it("isn't a sign-in page, even one that names the Builder as where to go next", () => {
    expect(
      isBuilderUrl("https://app.slack.com/workspace-signin?redir=%2Fgantry%2Fblock-kit-builder"),
    ).toBe(false);
    expect(isBuilderUrl("https://slack.com/signin")).toBe(false);
    expect(isBuilderUrl("https://workspace.slack.com/sso/saml")).toBe(false);
    expect(isBuilderUrl("https://app.slack.com/client/T0000001")).toBe(false);
    expect(isBuilderUrl("about:blank")).toBe(false);
  });
});
