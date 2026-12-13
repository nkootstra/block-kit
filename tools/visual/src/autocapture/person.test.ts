import { describe, expect, it } from "bun:test";
import { PassThrough } from "node:stream";
import { askPerson } from "./person";

function terminal(isTTY = true) {
  const input = new PassThrough();
  const output = new PassThrough();
  let written = "";
  output.on("data", (chunk) => (written += chunk));
  let interrupted = 0;
  return {
    input,
    terminal: { input, output, isTTY, onInterrupt: () => void interrupted++ },
    written: () => written,
    interrupted: () => interrupted,
  };
}

describe("askPerson", () => {
  it("asks for the instruction and resolves on Enter", async () => {
    const t = terminal();
    const asked = askPerson("catalog/table@expanded", t.terminal);
    t.input.write("\n");
    await asked;
    expect(t.written()).toContain("catalog/table@expanded");
  });

  it("refuses when nobody is at the terminal", async () => {
    expect(askPerson("a@expanded", terminal(false).terminal)).rejects.toThrow(
      "nobody is at the terminal",
    );
  });

  it("passes Ctrl-C at the prompt on to the run's interrupt handler", async () => {
    const t = terminal();
    const asked = askPerson("a@expanded", t.terminal);
    // Ctrl-C, as a terminal in raw mode sends it.
    t.input.write("\x03");
    expect(asked).rejects.toThrow("a@expanded: interrupted");
    await asked.catch(() => {});
    expect(t.interrupted()).toBe(1);
  });
});
