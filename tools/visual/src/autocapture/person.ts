/** Asking the person at the terminal to do what only a person can in the Builder (main.ts). */
import { createInterface } from "node:readline/promises";

export interface Terminal {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
  /** Whether a person can answer: stdin is a terminal. */
  isTTY: boolean;
  /** What Ctrl-C at the prompt does: the same as Ctrl-C anywhere else in the run. */
  onInterrupt(): void;
}

/**
 * Asks for `instruction` and resolves once the person presses Enter. Refuses when nobody is at the
 * terminal. readline takes Ctrl-C while it prompts, so it's passed on to `onInterrupt`.
 */
export async function askPerson(instruction: string, terminal: Terminal): Promise<void> {
  if (!terminal.isTTY)
    throw new Error(`${instruction}: needs a person at the Builder, and nobody is at the terminal`);
  const rl = createInterface({ input: terminal.input, output: terminal.output, terminal: true });
  // A closed prompt's question never settles in Bun, so Ctrl-C settles it here.
  const interrupted = new Promise<never>((_, reject) =>
    rl.on("SIGINT", () => {
      rl.close();
      terminal.onInterrupt();
      reject(new Error(`${instruction}: interrupted`));
    }),
  );
  try {
    await Promise.race([
      rl.question(`Do this in the Chromium window, then press Enter: ${instruction}\n`),
      interrupted,
    ]);
  } finally {
    rl.close();
  }
}
