/**
 * Which rich text takes a direction of its own (`dir="auto"`), held against Slack's references: the
 * editor's, and the details and output of the tasks of plans and task cards. No other does.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BlockKitProvider } from "./context";
import { Message } from "./Message";
import { type AnyView, View } from "./surfaces/View";

const FIXTURES = join(__dirname, "../../../fixtures");
const references = (readdirSync(FIXTURES, { recursive: true }) as string[]).filter((path) =>
  /(rich[-_]text|agents)[^@]*(@dark|@expanded|@expanded\+dark)?\.reference\.html\.br$/.test(path),
);

afterEach(cleanup);

/** The text of each `<div dir="auto">`, without its white space. */
const ownDirection = (root: ParentNode) =>
  [...root.querySelectorAll('div[dir="auto"]')].map((div) => div.textContent.replace(/\s+/g, ""));

describe('dir="auto" on rich text', () => {
  it.each(references)("stands where it does in %s", (path) => {
    const slack = document.implementation.createHTMLDocument("");
    slack.body.innerHTML = brotliDecompressSync(readFileSync(join(FIXTURES, path))).toString();
    const name = path.replace(/(@[^/]*)?\.reference\.html\.br$/, ".json");
    const payload = JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));
    const { container } = render(
      <BlockKitProvider>
        {payload.type ? <View view={payload as AnyView} /> : <Message blocks={payload.blocks} />}
      </BlockKitProvider>,
    );
    if (path.includes("@expanded")) {
      for (const toggle of container.querySelectorAll('[aria-expanded="false"]')) {
        fireEvent.click(toggle);
      }
      for (const task of container.querySelectorAll('[aria-expanded="false"]')) {
        fireEvent.click(task);
      }
    }
    expect(ownDirection(container)).toEqual(ownDirection(slack));
  });
});
