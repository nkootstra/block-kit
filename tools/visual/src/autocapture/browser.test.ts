import { describe, expect, it } from "bun:test";
import { editorUrl, isBuilderUrl } from "./browser";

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

describe("editorUrl", () => {
  const editor = `https://app.slack.com/block-kit-builder/T0000001/builder#${encodeURIComponent(
    '{"blocks":[{"type":"divider"}]}',
  )}`;

  it("sends the templates gallery, or the bare Builder of a team, to the team's editor", () => {
    expect(editorUrl("https://app.slack.com/block-kit-builder/T0000001/templates")).toBe(editor);
    expect(editorUrl("https://app.slack.com/block-kit-builder/T0000001")).toBe(editor);
  });

  it("leaves the editor, pages outside the Builder and a Builder without its team alone", () => {
    expect(
      editorUrl("https://app.slack.com/block-kit-builder/T0000001/builder#%7B%7D"),
    ).toBeUndefined();
    expect(
      editorUrl("https://app.slack.com/workspace-signin?redir=%2Fgantry%2Fblock-kit-builder"),
    ).toBeUndefined();
    expect(editorUrl("https://app.slack.com/block-kit-builder")).toBeUndefined();
  });
});
