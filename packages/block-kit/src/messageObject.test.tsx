import type { AnyBlock } from "@slack/types";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Message, type SlackAttachment } from "./Message";

afterEach(cleanup);

// What a message object from `conversations.history` shows around its blocks.

describe("the thread summary", () => {
  it.each([
    [1, "1 reply"],
    [3, "3 replies"],
  ])("counts %i as %s", (reply_count, text) => {
    render(<Message message={{ text: "Released", reply_count }} />);
    expect(screen.getByRole("button", { name: text })).toBeTruthy();
  });

  it("is left out without replies", () => {
    render(<Message message={{ text: "Released", reply_count: 0 }} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("a legacy attachment", () => {
  const attach = (attachment: SlackAttachment) =>
    render(<Message message={{ text: "Incident", attachments: [attachment] }} />).container;

  it("shows its blocks", () => {
    attach({
      blocks: [
        { type: "section", text: { type: "plain_text", text: "Inside the attachment" } },
      ] as AnyBlock[],
    });
    expect(screen.getByText("Inside the attachment")).toBeTruthy();
  });

  it("shows each field's title and value", () => {
    attach({
      fields: [
        { title: "Severity", value: "*High*", short: true },
        { title: "Service", value: "api", short: true },
      ],
    });
    expect(screen.getByText("Severity")).toBeTruthy();
    expect(screen.getByText("High").tagName).toBe("B");
    expect(screen.getByText("Service")).toBeTruthy();
    expect(screen.getByText("api")).toBeTruthy();
  });

  it.each([
    ["good", "rgb(46, 182, 125)"],
    ["warning", "rgb(236, 178, 46)"],
    ["danger", "rgb(224, 30, 90)"],
    ["36a64f", "rgb(54, 166, 79)"],
  ])("draws its bar for the color %s", (color, drawn) => {
    const container = attach({ color, text: "5xx responses" });
    const bar = container.querySelector<HTMLElement>(".sbk-attachment__bar");
    expect(bar?.style.backgroundColor).toBe(drawn);
  });
});
