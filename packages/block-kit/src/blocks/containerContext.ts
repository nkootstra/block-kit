import { createContext, useContext } from "react";

/** True for blocks rendered anywhere inside a `container` block's `child_blocks`. */
export const InContainerContext = createContext(false);

export function useInContainer(): boolean {
  return useContext(InContainerContext);
}

/** True for blocks another block draws a box around, a `container` or a `callout`, at any depth. */
export const NestedContext = createContext(false);
