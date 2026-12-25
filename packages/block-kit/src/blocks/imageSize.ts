import { useRef, useState } from "react";
import { useClientLayoutEffect } from "../useClientLayoutEffect";

interface Size {
  width: number;
  height: number;
}

/**
 * What Slack fits an image into: in a message and on the Home tab, in a modal, and a workspace file
 * anywhere (catalog/image/slack-image; one that isn't square isn't recorded). Image.css and
 * Surfaces.css have the same limits, so an image doesn't jump once it has loaded.
 */
const BOXES = {
  image: { width: 600, height: 400 },
  modal: { width: 464, height: 464 },
  file: { width: 400, height: 400 },
} satisfies Record<string, Size>;

/**
 * The size Slack gives an image before a narrower column scales it down: one scale for both sides,
 * never enlarged, each rounded down to a whole pixel. 640 x 434 is 589 x 400 in a message, and 600 x
 * 800 is 348 x 463 in a modal, where 800 * (464 / 800) comes out just under 464 (tall-images).
 */
function fitImage({ width, height }: Size, box: Size): Size {
  const scale = Math.min(1, box.width / width, box.height / height);
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
}

/**
 * Sizes an `<img>` as Slack does once its own sides are known. The height is a percentage padding,
 * as in Slack: a browser rounds that otherwise than the height it derives from an image's sides, and
 * the text below would be painted a pixel lower (extra/fidelity/layout/outer-lines).
 */
export function useSlackImageSize(url: string | undefined, box: keyof typeof BOXES) {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState<Size & { url?: string }>();
  const measure = () => {
    const img = ref.current;
    // A broken image has no sides.
    if (img?.complete && img.naturalWidth > 0 && img.naturalHeight > 0)
      setLoaded({ url, width: img.naturalWidth, height: img.naturalHeight });
  };
  // A server-rendered image can have loaded before React listens, and a cached one before it paints.
  useClientLayoutEffect(measure, [url]);

  if (!loaded || loaded.url !== url) return { ref, onLoad: measure, style: undefined };
  const { width, height } = fitImage(loaded, BOXES[box]);
  return {
    ref,
    onLoad: measure,
    style: { width, height: 0, paddingTop: `${(height / width) * 100}%` },
  };
}
