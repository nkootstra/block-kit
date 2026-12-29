import { describe, expect, test } from "bun:test";
import { directoryOrder } from "./directoryOrder";

const open = (text: string) => ({ text, locked: false });

describe("directoryOrder", () => {
  test("lists the redacted names in the order the options show them", () => {
    expect(
      directoryOrder([
        open("channel-one"),
        open("User One (you)"),
        { text: " channel-two", locked: true },
        open("User Two User Two"),
      ]),
    ).toEqual(["channel-one", "User One", "channel-two:private", "User Two"]);
  });

  test("skips options that aren't directory entries and repeats", () => {
    expect(directoryOrder([open("Option 1"), open("channel-one"), open("channel-one")])).toEqual([
      "channel-one",
    ]);
  });

  // redact.ts numbers in words up to twenty and in digits from there.
  test("lists the names numbered past twenty", () => {
    expect(
      directoryOrder([
        open("User Twenty"),
        open("User 21User 21"),
        {
          text: "User 22AGENT",
          locked: false,
          member: { you: false, badge: "AGENT", real: false },
        },
        { text: "channel-21", locked: true },
      ]),
    ).toEqual(["User Twenty", "User 21", "User 22:badge=AGENT", "channel-21:private"]);
  });

  test("carries what a member's row shows as flags", () => {
    expect(
      directoryOrder([
        {
          text: "User One(you)",
          locked: false,
          member: { you: true, real: false, presence: "dnd" },
        },
        {
          text: "User TwoAGENT",
          locked: false,
          member: { you: false, badge: "AGENT", real: false, presence: "active" },
        },
        {
          text: "User ThreeUser Three",
          locked: false,
          member: { you: false, real: true, presence: "slackbot" },
        },
      ]),
    ).toEqual([
      "User One:you:presence=dnd",
      "User Two:badge=AGENT:presence=active",
      "User Three:real:presence=slackbot",
    ]);
  });
});
