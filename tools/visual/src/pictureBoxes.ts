import type { Box } from "./layout";

/**
 * Where the elements `selector` matches show an emoji or an image: an `<img>`, an `<image>` in an
 * `<svg>`, a video or canvas, or a background image other than a gradient or an SVG, which are
 * icons and fills. Each box is what the image itself is drawn in, without its border and padding,
 * cut to what its scrollers show, relative to the first match. Runs in the page through
 * `page.evaluate`, so it must stay self-contained.
 */
export function pictureBoxes(selector: string): Box[] {
  const roots = [...document.querySelectorAll(selector)];
  const first = roots[0];
  if (!first) throw new Error(`no element matches ${selector}`);
  const origin = first.getBoundingClientRect();
  const boxes: Box[] = [];
  const elements = new Set(roots.flatMap((root) => [root, ...root.querySelectorAll("*")]));
  for (const el of elements) {
    const style = getComputedStyle(el);
    const image = /^(img|image|video|canvas)$/i.test(el.tagName);
    if (!image && !/url\("?(?!"?data:image\/svg)/.test(style.backgroundImage)) continue;
    if (style.visibility !== "visible") continue;
    const rect = el.getBoundingClientRect();
    let { left, top, right, bottom } = rect;
    if (image && el instanceof HTMLElement) {
      const inset = (side: "Left" | "Top" | "Right" | "Bottom") =>
        Number.parseFloat(style[`border${side}Width`]) + Number.parseFloat(style[`padding${side}`]);
      left += inset("Left");
      top += inset("Top");
      right -= inset("Right");
      bottom -= inset("Bottom");
    }
    for (let e = el.parentElement; e; e = e.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(e);
      const box = e.getBoundingClientRect();
      if (overflowX !== "visible") {
        left = Math.max(left, box.left + e.clientLeft);
        right = Math.min(right, box.left + e.clientLeft + e.clientWidth);
      }
      if (overflowY !== "visible") {
        top = Math.max(top, box.top + e.clientTop);
        bottom = Math.min(bottom, box.top + e.clientTop + e.clientHeight);
      }
    }
    if (right <= left || bottom <= top) continue;
    boxes.push({
      x: left - origin.left,
      y: top - origin.top,
      width: right - left,
      height: bottom - top,
    });
  }
  return boxes;
}
