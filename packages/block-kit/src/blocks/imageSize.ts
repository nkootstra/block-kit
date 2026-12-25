import { type CSSProperties, type RefObject, useRef, useState } from "react";
import { useClientLayoutEffect } from "../useClientLayoutEffect";

/** Slack draws no image higher than this (catalog/image/title, extra/home/common-blocks). */
const MAX_HEIGHT = 400;

export interface Size {
  width: number;
  height: number;
}

/**
 * The size Slack gives an image before its column makes it narrower: never larger than it is, at
 * most 400px high and `maxWidth` wide, each step in whole pixels. So 640 x 434 becomes 589 x 400.
 */
export function slackImageSize({ width, height }: Size, maxWidth = Infinity): Size {
  if (height > MAX_HEIGHT) {
    width = Math.floor((width * MAX_HEIGHT) / height);
    height = MAX_HEIGHT;
  }
  if (width > maxWidth) {
    height = Math.floor((height * maxWidth) / width);
    width = maxWidth;
  }
  return { width: Math.max(1, width), height: Math.max(1, height) };
}

/**
 * Sizes an `<img>` as Slack does once its own sides are known. The height is a percentage padding,
 * as in Slack: a browser rounds that otherwise than the height it derives from an image's sides, and
 * the text below would be painted a pixel lower (extra/fidelity/layout/outer-lines).
 */
export function useSlackImageSize(
  url: string | undefined,
  maxWidth?: number,
): { ref: RefObject<HTMLImageElement | null>; onLoad: () => void; style?: CSSProperties } {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState<Size & { url?: string }>();
  const measure = () => {
    const img = ref.current;
    // An SVG without sides of its own has none here either.
    if (img?.complete && img.naturalWidth > 0 && img.naturalHeight > 0)
      setLoaded({ url, width: img.naturalWidth, height: img.naturalHeight });
  };
  // A server-rendered image can have loaded before React listens, and a cached one before it paints.
  useClientLayoutEffect(measure, [url]);

  if (!loaded || loaded.url !== url) return { ref, onLoad: measure };
  const { width, height } = slackImageSize(loaded, maxWidth);
  return {
    ref,
    onLoad: measure,
    style: { width, height: 0, paddingTop: `${(height / width) * 100}%` },
  };
}
