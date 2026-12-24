import type { KeyboardEvent } from "react";

/**
 * Whether a key press belongs to an input method, as for Japanese, Chinese or Korean: Enter then
 * accepts the text being composed, and the arrow keys and Escape work its list of candidates.
 * Safari ends the composition before it reports that Enter, and marks it only with key code 229.
 */
export function isComposing(e: KeyboardEvent): boolean {
  return e.nativeEvent.isComposing || e.keyCode === 229;
}
