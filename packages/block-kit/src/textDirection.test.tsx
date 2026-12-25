/**
 * Where text takes its own direction (`dir="auto"`), held against every resting reference of Slack,
 * in light and in dark: the same texts carry it in ours, and no other.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "./context";
import { clickAsync } from "./elements/test-utils";
import { Message } from "./Message";
import { type AnyView, View } from "./surfaces/View";

const FIXTURES = join(__dirname, "../../../fixtures");

/** The text in each `<span dir="auto">` of a page without its white space, in alphabetical order. */
function ownDirection(html: string): string[] {
  const page = document.implementation.createHTMLDocument("");
  page.body.innerHTML = html;
  // Slack's hidden `> ` and line breaks, there for the clipboard.
  for (const hidden of page.querySelectorAll(".copy_only")) hidden.remove();
  // An attachment's blocks past the fifth and the rest of a long text: Slack leaves them out until "Show more" is pressed.
  for (const hidden of page.querySelectorAll(".sbk-block[hidden], .sbk-rest[hidden]"))
    hidden.remove();
  // A disabled control's reason for screen readers: nobody sees it, and ours gives it to the
  // controls Slack leaves without (a date picker, radio buttons, a multi-select).
  for (const hidden of page.querySelectorAll(".offscreen")) hidden.remove();
  for (const hidden of page.querySelectorAll(".sbk-disabled > .sbk-visually-hidden"))
    hidden.remove();
  return [...page.querySelectorAll('span[dir="auto"]')]
    .map((span) => span.textContent.replace(/\s+/g, ""))
    .sort();
}

const references = (readdirSync(FIXTURES, { recursive: true }) as string[]).filter((path) =>
  /^[^@]+(@dark)?\.reference\.html\.br$/.test(path),
);

describe('dir="auto"', () => {
  it.each(references)("stands on the texts it does in %s", (path) => {
    const slack = brotliDecompressSync(readFileSync(join(FIXTURES, path))).toString();
    // A date leaves out its year by how far away it is, so it reads as it did when it was recorded.
    const recorded = /"capturedAt":"([^"]+)"/.exec(slack)![1]!;
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(recorded) });
    const name = path.replace(/(@dark)?\.reference\.html\.br$/, ".json");
    const payload = JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));
    const ours = renderToStaticMarkup(
      // The references' dates are in the time zone of whoever recorded them, and their Slack files
      // were there to show. Whoever recorded them isn't the user a payload names in
      // `visible_to_user_ids`, so Slack left those elements out.
      <BlockKitProvider
        timeZone="Europe/Amsterdam"
        identity={{ user: { id: "U00000000" } }}
        resolvers={{ slackFile: ({ url }) => (url ? { url } : undefined) }}
      >
        {payload.type ? (
          <View view={payload as AnyView} />
        ) : payload.blocks ? (
          <Message blocks={payload.blocks} />
        ) : (
          // The Builder previews an attachment on its own, without the message's blocks.
          <Message message={payload} />
        )}
      </BlockKitProvider>,
    );
    expect(ownDirection(ours)).toEqual(ownDirection(slack));
  });

  /** What carries it in `selector` once `element` is drawn in a message and `open` has run. */
  async function opened(element: object, open: () => unknown, selector: string) {
    render(
      <BlockKitProvider>
        <Message blocks={[{ type: "actions", elements: [element] }] as never} />
      </BlockKitProvider>,
    );
    await open();
    return ownDirection(document.querySelector(selector)!.outerHTML);
  }
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const plain = (text: string) => ({ type: "plain_text", text });
  const option = (text: string) => ({ text: plain(text), value: text });

  // extra/fidelity/overflow/many-items@open
  it("stands on the options of an open overflow menu", async () => {
    const overflow = {
      type: "overflow",
      action_id: "a",
      options: [option("Edit"), option("Copy")],
    };
    const press = () => fireEvent.click(screen.getByRole("button"));
    expect(await opened(overflow, press, ".sbk-overflow__menu")).toEqual(["Copy", "Edit"]);
  });

  // extra/fidelity/option-group/many-items@open
  it("stands on the options and the group names of an open select", async () => {
    const select = {
      type: "static_select",
      action_id: "a",
      option_groups: [{ label: plain("Letters"), options: [option("Alpha"), option("Bravo")] }],
    };
    const press = () => fireEvent.click(screen.getByRole("combobox"));
    expect(await opened(select, press, ".sbk-select__menu")).toEqual(["Alpha", "Bravo", "Letters"]);
  });

  // extra/fidelity/overflow/many-items@confirm: not on its title and buttons.
  it("stands on the text of a confirm dialog alone", async () => {
    const confirm = {
      title: plain("Sure?"),
      text: plain("It goes."),
      confirm: plain("Yes"),
      deny: plain("No"),
    };
    const button = { type: "button", action_id: "a", text: plain("Delete"), confirm };
    const press = () => clickAsync(screen.getByRole("button"));
    expect(await opened(button, press, ".sbk-confirm")).toEqual(["Itgoes."]);
  });
});
