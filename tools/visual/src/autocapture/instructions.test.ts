import { describe, expect, it } from "bun:test";
import { AWAY, type Input, kindOf, perform, type Waiting } from "./instructions";

function recorder(stillWaiting = false) {
  const calls: string[] = [];
  const input: Input = {
    move: async (x, y) => void calls.push(`move ${x},${y}`),
    click: async (x, y) => void calls.push(`click ${x},${y}`),
    down: async () => void calls.push("down"),
    up: async () => void calls.push("up"),
    press: async (key) => void calls.push(`press ${key}`),
    type: async (text) => void calls.push(`type ${text}`),
    wheel: async (by) => void calls.push(`wheel ${by}`),
    front: async () => void calls.push("front"),
    wait: async (ms) => void calls.push(`wait ${ms}`),
    waiting: async () => stillWaiting,
  };
  return { calls, input };
}

const box = { x: 0, y: 0, width: 10, height: 10 };

describe("kindOf", () => {
  it("tells the window waits, real input and what needs a person apart", () => {
    expect(kindOf("a: bring the Builder's window to the front, uncovered, and focus it")).toBe(
      "focus",
    );
    expect(kindOf("a: click into the Builder page so it has focus")).toBe("focus");
    expect(kindOf({ name: "a", do: "hover", x: 1, y: 2 })).toBe("input");
    expect(kindOf("catalog/table@expanded")).toBe("manual");
    expect(kindOf({ name: "a", do: "manual" })).toBe("manual");
  });
});

describe("perform", () => {
  it("moves onto a hover target from off the preview, so the page sees the pointer arrive", async () => {
    const { calls, input } = recorder();
    expect(await perform({ name: "a", do: "hover", x: 600, y: 300, box }, input)).toBe(true);
    expect(calls).toEqual([`move ${AWAY.x},${AWAY.y}`, "move 600,300"]);
  });

  it("clicks, presses, types, turns the wheel and moves away with real input", async () => {
    const { calls, input } = recorder();
    const steps: Waiting[] = [
      { name: "a", do: "click", x: 5, y: 6, box },
      { name: "a", do: "key", key: "Tab" },
      { name: "a", do: "type", text: "Option 3" },
      { name: "a", do: "wheel", by: 280 },
      { name: "a", do: "move-away" },
    ];
    for (const step of steps) await perform(step, input);
    expect(calls).toEqual([
      "click 5,6",
      "press Tab",
      "type Option 3",
      "wheel 280",
      `move ${AWAY.x},${AWAY.y}`,
    ]);
  });

  it("holds the button down on a press, and lets it go off the control", async () => {
    const { calls, input } = recorder();
    expect(await perform({ name: "a", do: "press", x: 5, y: 6, box }, input)).toBe(true);
    expect(calls).toEqual(["move 5,6", "down"]);
    expect(await perform({ name: "a", do: "release" }, input)).toBe(true);
    expect(calls.slice(2)).toEqual([`move ${AWAY.x},${AWAY.y}`, "up"]);
  });

  it("types a letter after a chip field's click only if the list didn't open", async () => {
    const chips = {
      name: "a",
      seq: 4,
      do: "click",
      x: 5,
      y: 6,
      fallback: "if the list doesn't open, type one letter",
    };
    const open = recorder(false);
    await perform(chips, open.input);
    expect(open.calls).toEqual(["click 5,6", "wait 1500"]);
    const closed = recorder(true);
    await perform(chips, closed.input);
    expect(closed.calls).toEqual(["click 5,6", "wait 1500", "press a"]);
  });

  it("raises the window for the focus waits", async () => {
    const { calls, input } = recorder();
    await perform("a: click into the Builder page so it has focus", input);
    expect(calls).toEqual(["front"]);
  });

  it("leaves a manual wait to a person", async () => {
    const { calls, input } = recorder();
    expect(await perform("catalog/table@expanded", input)).toBe(false);
    expect(calls).toEqual([]);
  });

  it("refuses an instruction that doesn't say where", async () => {
    const { input } = recorder();
    expect(perform({ name: "a", do: "click" }, input)).rejects.toThrow("without x and y");
  });
});
