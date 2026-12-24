import { act, cleanup } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Mrkdwn } from "./Mrkdwn";
import { RichText } from "./blocks/RichText";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const FORMAT = "{date_short}";
const NEAR = Date.parse("2026-11-30T12:00:00Z") / 1000;
const richText = {
  type: "rich_text",
  elements: [
    {
      type: "rich_text_section",
      elements: [{ type: "date", timestamp: NEAR, format: FORMAT, fallback: "fallback" }],
    },
  ],
} as never;

describe("a date rendered on a server and read later", () => {
  for (const [where, element] of [
    ["mrkdwn", <Mrkdwn key="m" text={`<!date^${NEAR}^${FORMAT}|fallback>`} />],
    ["a mrkdwn link", <Mrkdwn key="l" text={`<!date^${NEAR}^${FORMAT}^https://example.com|x>`} />],
    ["rich text", <RichText key="r" block={richText} blockId="b" index={0} />],
  ] as const) {
    it(`shows the reader's date in ${where}, without a hydration error`, async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-24T12:00:00Z") });
      const host = document.createElement("div");
      host.innerHTML = renderToString(element);
      expect(host.textContent).toBe("Nov 30");

      vi.setSystemTime(Date.parse("2027-08-01T12:00:00Z"));
      const errors: unknown[] = [];
      const root = await act(async () =>
        hydrateRoot(host, element, { onRecoverableError: (error) => errors.push(error) }),
      );
      expect(host.textContent).toBe("Nov 30, 2026");
      expect(errors).toEqual([]);
      act(() => root.unmount());
    });
  }
});
