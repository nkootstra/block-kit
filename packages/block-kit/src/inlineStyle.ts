import type { CSSProperties } from "react";

type Styled = HTMLElement | SVGElement;

/**
 * The `style` of an element that needs it to show its content, and a `ref` that sets it again when
 * the browser ignored it: `<div {...inlineStyle({ color })}>`. A page whose Content Security Policy
 * forbids inline styles ignores every `style` attribute in a server's HTML, and React doesn't repair
 * one when it hydrates. Styles set from a script are allowed there.
 */
export function inlineStyle(style: CSSProperties | undefined) {
  return {
    style,
    ref: (el: Styled | null) => {
      if (el) restoreStyle(el, style);
    },
  };
}

/** Sets the properties of `style` that `el` lacks: none, unless the server's were ignored. */
export function restoreStyle(el: Styled, style: CSSProperties = {}): void {
  for (const [key, value] of Object.entries(style)) {
    if (value === undefined) continue;
    const name = key.startsWith("--") ? key : key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    if (el.style.getPropertyValue(name)) continue;
    // A number is a length in pixels, or the bare value of a custom property. React also knows
    // properties without a unit (`opacity`, `lineHeight`): give those here as a string.
    const length = typeof value === "number" && !key.startsWith("--");
    el.style.setProperty(name, length ? `${value}px` : String(value));
  }
}
