/**
 * Turns a chart's axis title around the middle of the box it was frozen in.
 *
 * Slack turns the title a quarter around its own middle, and so do we. References are captured on a
 * screen with two device pixels to a CSS pixel, where a width can end on half of a 1/64px. The
 * comparison's screen can't lay that out, so snapshot.js froze the width half a unit wider, while
 * `transform-origin` kept the middle of the exact one: 1/256px beside the middle of the box. That can
 * be just enough for Chromium to draw one letter of the title in another place than in ours
 * (extra/charts/area-twelve-series, extra/fidelity/video/longest).
 *
 * Only a box whose exact width, twice the origin, ends on that half turns around the middle of its
 * frozen one. A title that Slack turned around any other point keeps that point.
 *
 * This is done in the HTML, before the page is drawn. Changed in a page that was drawn already, the
 * letter in area-twelve-series stayed where it was.
 */
export function centerTitles(html: string): string {
  return html.replace(/(?<=\sstyle=")[^"]*/g, (style) => {
    if (!/(?:^|;)rotate:-?90deg(?:;|$)/.test(style)) return style;
    const width = Number(/(?:^|;)width:([\d.]+)px/.exec(style)?.[1]);
    return style.replace(/((?:^|;)transform-origin:)([\d.]+)px/, (origin, name, middle) => {
      const units = (width - 2 * Number(middle)) * 64;
      // The origin is printed to six digits: from 1000px up they don't tell a half from a whole.
      if (Number(middle) >= 1000 || !(Math.abs(units - 0.5) < 0.2)) return origin;
      return `${name}${width / 2}px`;
    });
  });
}
