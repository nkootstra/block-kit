import * as React from "react";

// The few DOM events the drivers send, without @testing-library: each one runs inside React's
// `act`, so state updates, effects and the promises they start have settled before it returns.

/**
 * React's `act` warns unless the environment says it's a test. Set only when nothing else has, so a
 * suite that turned it off keeps it off.
 */
const scope = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
scope.IS_REACT_ACT_ENVIRONMENT ??= true;

type Act = (work: () => unknown) => PromiseLike<void>;

function reactAct(): Act {
  // Read from the namespace: React before 18.3 has no `act` export, and a named import of it
  // would fail to load instead of saying why.
  const act = (React as { act?: Act }).act;
  if (typeof act !== "function") {
    throw new Error("@nkootstra/block-kit/testing needs React 18.3 or later, which exports act.");
  }
  return act;
}

/** The `act` that is open now, for every surface in the file. */
interface Scope {
  joined: Promise<void>[];
  closing: boolean;
  ended: Promise<void>;
  /** Set on an `act` that only waits for handlers: ends that wait. */
  giveWay?: () => void;
}
let open: Scope | undefined;

const start = async (work: () => unknown) => {
  await work();
};

/**
 * Runs `work` inside an async `act`. React has one `act` at a time: of two that overlap, the first to
 * end leaves the other's queue behind, and nothing renders after that. So work that starts while one
 * is open runs inside that one, and waits for its end. Only a wait for a handler makes way for other
 * work, as the handler may be waiting for that.
 */
async function run(work: () => unknown, giveWay?: () => void): Promise<void> {
  if (open && (open.closing || !open.giveWay !== !giveWay)) {
    if (!giveWay) {
      // Closed at once, or another wait could still join it, which nobody tells to end.
      open.closing = true;
      open.giveWay?.();
    }
    await open.ended;
    return run(work, giveWay);
  }
  if (open) {
    const { joined, ended, giveWay: others } = open;
    if (others && giveWay) open.giveWay = () => (others(), giveWay());
    const own = start(work);
    joined.push(own);
    await Promise.allSettled([own, ended]);
    return own;
  }
  const act = reactAct();
  let end = () => {};
  const scope: Scope = {
    joined: [],
    closing: false,
    ended: new Promise<void>((resolve) => (end = resolve)),
    giveWay,
  };
  open = scope;
  try {
    await act(async () => {
      scope.joined.unshift(start(work));
      // Work that joins meanwhile makes the list longer.
      for (const one of scope.joined) await one.catch(() => {});
      scope.closing = true;
    });
  } finally {
    open = undefined;
    end();
  }
  return scope.joined[0];
}

/** Runs `work` inside `act`, then lets the microtasks it queued run. */
export function settle(work: () => unknown = () => {}): Promise<void> {
  return run(work);
}

/** Waits inside `act` for `promise`, or until other work needs the `act`: the caller looks again. */
export function waitFor(promise: Promise<unknown>): Promise<void> {
  let giveWay = () => {};
  const interrupted = new Promise<void>((resolve) => (giveWay = resolve));
  return run(() => Promise.race([promise, interrupted]), giveWay);
}

/** Runs `work` inside a synchronous `act`: a render or unmount is done when it returns. */
export function settleNow(work: () => void): void {
  void reactAct()(work);
}

/** Waits `ms` on the real clock inside `act`, for a debounced handler (typing, a search). */
export function wait(ms: number): Promise<void> {
  return settle(() => new Promise((resolve) => setTimeout(resolve, ms)));
}

export function click(element: Element): Promise<void> {
  return settle(() => {
    (element as HTMLElement).click();
  });
}

export function keyDown(element: Element, key: string): Promise<void> {
  return settle(() => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

export function focus(element: Element): Promise<void> {
  return settle(() => {
    (element as HTMLElement).focus();
  });
}

export function blur(element: Element): Promise<void> {
  return settle(() => {
    (element as HTMLElement).blur();
  });
}

/**
 * Types `value` into a field, as a user's edit reaches React: the value is set past the setter
 * React watches, then an `input` event fires, so the component's `onChange` sees the change.
 */
export function typeInto(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  return settle(() => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")?.set;
    if (setter) setter.call(field, value);
    else field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Element names whose text reads as its own line or cell, so `textOf` puts a space around it. */
const INLINE = new Set([
  "A",
  "ABBR",
  "B",
  "CODE",
  "DEL",
  "EM",
  "I",
  "IMG",
  "INS",
  "MARK",
  "S",
  "SMALL",
  "SPAN",
  "STRIKE",
  "STRONG",
  "SUB",
  "SUP",
  "TIME",
  "U",
]);

/** A payload's text as {@link textOf} reads it once it's drawn: each run of whitespace is one space. */
export function asRead(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The text a user reads in `node`, with whitespace collapsed: text in separate boxes (blocks,
 * buttons, cells) is spaced apart, where `textContent` would run it together. Hidden content is
 * left out, a field counts with its value, and an emoji with its character or shortcode.
 */
export function textOf(node: Node, { named = false } = {}): string {
  const parts: string[] = [];
  const walk = (current: Node) => {
    if (current.nodeType === 3) {
      parts.push(current.nodeValue ?? "");
      return;
    }
    if (current.nodeType !== 1) return;
    const element = current as HTMLElement;
    if (element.hidden || element.tagName === "STYLE" || element.tagName === "SCRIPT") return;
    if (named && element.getAttribute("aria-hidden") === "true") return;
    if (element.namespaceURI === "http://www.w3.org/2000/svg") return;
    // An emoji is an image: read the character it was typed as, or its shortcode.
    if (element.dataset.text !== undefined || element.classList.contains("sbk-emoji")) {
      parts.push(element.dataset.text ?? element.querySelector("img")?.alt ?? "");
      return;
    }
    const inline = INLINE.has(element.tagName);
    if (!inline) parts.push(" ");
    if (element.tagName === "INPUT" || element.tagName === "TEXTAREA") {
      const field = element as HTMLInputElement;
      if (field.type !== "checkbox" && field.type !== "radio") parts.push(field.value);
    }
    // A line break, and the gap that stands for a blank line.
    if (element.tagName === "BR" || element.classList.contains("sbk-rich-text__br"))
      parts.push(" ");
    for (const child of element.childNodes) walk(child);
    if (!inline) parts.push(" ");
  };
  walk(node);
  return asRead(parts.join(""));
}
