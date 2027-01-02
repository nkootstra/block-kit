/**
 * Places the reference's link card by where its link is on this screen, and returns the card's new
 * top, or null when it stays as recorded.
 *
 * Slack puts the card 12px above its link and rounds that to a whole pixel. The references were
 * captured on a screen with two device pixels to a CSS pixel, where Chromium places text on half
 * pixels: a 13px link in a 19.5px line is half a pixel lower there than at one. That can round to
 * the next pixel (extra/fidelity/plan/link-details@link-card): the link is at 84px and its card at
 * -18px there, as ours are on such a screen, and here they are at 83.5px and -19px.
 *
 * A page zoomed to 2 is laid out as on the capture's screen, so the reference itself tells where
 * its link was. Only a card that stands exactly where the rule puts it there is moved, to where the
 * same rule puts it here; any other stays frozen. Nothing of ours is looked at. Runs in the page
 * through `page.evaluate`, so it must stay self-contained.
 */
export function placeLinkCard(link: string): number | null {
  const GAP = 12;
  const root = document.getElementById("sbk-reference");
  const anchor = root?.querySelector(link);
  const layers = document.querySelectorAll<HTMLElement>('[data-sbk-layer="popover"]');
  const card = layers[0]?.firstElementChild;
  if (!root || !anchor || !card || layers.length !== 1) return null;

  const placedAt = (zoom: number) => {
    const above = anchor.getBoundingClientRect().top - root.getBoundingClientRect().top;
    return Math.round((above - card.getBoundingClientRect().height) / zoom - GAP);
  };
  const here = placedAt(1);
  const page = document.documentElement;
  const before = page.style.zoom;
  page.style.zoom = "2";
  const captured = placedAt(2);
  page.style.zoom = before;

  const layer = layers[0]!;
  if (Number.parseFloat(layer.style.top) !== captured || here === captured) return null;
  layer.style.top = `${here}px`;
  // snapshot.js pads the page for a layer that sticks out above the message.
  const padding = Number.parseFloat(getComputedStyle(document.body).paddingTop);
  document.body.style.paddingTop = `${Math.max(padding, -here)}px`;
  return here;
}
