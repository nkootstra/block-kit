import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useClientLayoutEffect } from "../useClientLayoutEffect";

/**
 * A container's content width, so a chart can lay itself out to the real width. It is measured
 * before the browser first paints, and followed by a ResizeObserver from then on. `fallback` is for
 * the server, and for the first render in the browser, which has to give the server's HTML.
 */
export function useContainerWidth(fallback: number) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(fallback);

  useClientLayoutEffect(() => {
    const el = ref.current;
    // jsdom (used in tests) has no ResizeObserver; fall back to the static width there.
    if (!el || typeof ResizeObserver === "undefined") return;
    // The layout's own width, unlike getBoundingClientRect's: a dialog that opens growing doesn't
    // change it. A container that isn't shown has none ("auto", "100%").
    const shown = getComputedStyle(el).width;
    if (shown.endsWith("px") && parseFloat(shown) > 0) setWidth(parseFloat(shown));
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      // Observers run right before the paint: drawn at once, a chart that is resized, or shown in a
      // container that opens, is never painted at its previous width.
      if (w) flushSync(() => setWidth(w));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
}
