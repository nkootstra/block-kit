/**
 * Following `window.sbkCaptureWaiting` (capture.js) with trusted input: Playwright's pointer and
 * keyboard go through the browser's input pipeline, so the page sees the same events, `:hover`,
 * `:focus-visible` and default actions as from a person at the mouse.
 */

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What capture.js asks for: an object for real input, a string for anything else. */
export type Waiting =
  | string
  | {
      seq?: number;
      name: string;
      do: string;
      x?: number;
      y?: number;
      box?: Box;
      key?: string;
      text?: string;
      by?: number;
      fallback?: string;
    };

/** The page, as far as following an instruction needs it (Playwright's page.mouse and keyboard). */
export interface Input {
  move(x: number, y: number): Promise<void>;
  click(x: number, y: number): Promise<void>;
  /** Holds the mouse button down where the pointer is, and lets it go. */
  down(): Promise<void>;
  up(): Promise<void>;
  press(key: string): Promise<void>;
  type(text: string): Promise<void>;
  /** Turns the wheel `by` pixels down where the pointer is. */
  wheel(by: number): Promise<void>;
  /** Raises the window and gives the page focus. */
  front(): Promise<void>;
  wait(ms: number): Promise<void>;
  /** Whether the instruction numbered `seq` is still waiting. */
  waiting(seq: number | undefined): Promise<boolean>;
}

/**
 * Where the pointer goes when it must leave the preview: over the Builder's code pane, left of the
 * preview in the 1440px window.
 */
export const AWAY = { x: 120, y: 420 };

const FOCUS = /bring the Builder's window to the front|click into the Builder page so it has focus/;

/** `focus` for the waits on the window, `input` for real input, `manual` for a person. */
export function kindOf(waiting: Waiting): "focus" | "input" | "manual" {
  if (typeof waiting === "string") return FOCUS.test(waiting) ? "focus" : "manual";
  return ["hover", "move-away", "click", "press", "release", "key", "type", "wheel"].includes(
    waiting.do,
  )
    ? "input"
    : "manual";
}

/** What a person has to do for a `manual` wait, for the terminal. */
export function describeManual(waiting: Waiting): string {
  if (typeof waiting === "string") return waiting;
  return `${waiting.name}: ${waiting.do}${waiting.fallback ? ` (${waiting.fallback})` : ""}`;
}

/** Performs a `focus` or `input` wait. Returns false for a `manual` one, which it leaves alone. */
export async function perform(waiting: Waiting, input: Input): Promise<boolean> {
  const kind = kindOf(waiting);
  if (kind === "focus") {
    await input.front();
    return true;
  }
  if (kind === "manual" || typeof waiting === "string") return false;
  const at = () => {
    if (typeof waiting.x !== "number" || typeof waiting.y !== "number")
      throw new Error(`${waiting.name}: a ${waiting.do} instruction without x and y`);
    return [waiting.x, waiting.y] as const;
  };
  switch (waiting.do) {
    case "hover": {
      // A hover counts only once the pointer moves onto the control after the instruction
      // appears, so leave first: a pointer already resting there sends no move.
      const [x, y] = at();
      await input.move(AWAY.x, AWAY.y);
      await input.move(x, y);
      break;
    }
    case "move-away":
      await input.move(AWAY.x, AWAY.y);
      break;
    case "click": {
      const [x, y] = at();
      await input.click(x, y);
      // A multi-select showing chips may not open on the click; capture.js then asks for a letter.
      if (waiting.fallback && /type one letter/.test(waiting.fallback)) {
        await input.wait(1500);
        if (await input.waiting(waiting.seq)) await input.press("a");
      }
      break;
    }
    case "press": {
      const [x, y] = at();
      await input.move(x, y);
      await input.down();
      break;
    }
    case "release":
      // Off the control first: released there, the button would click it.
      await input.move(AWAY.x, AWAY.y);
      await input.up();
      break;
    case "key":
      if (!waiting.key) throw new Error(`${waiting.name}: a key instruction without a key`);
      await input.press(waiting.key);
      break;
    case "type":
      if (waiting.text === undefined)
        throw new Error(`${waiting.name}: a type instruction without text`);
      await input.type(waiting.text);
      break;
    case "wheel":
      if (!waiting.by) throw new Error(`${waiting.name}: a wheel instruction without a distance`);
      await input.wheel(waiting.by);
      break;
  }
  return true;
}
