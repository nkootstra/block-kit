/**
 * Whether the last key was an Escape that followed the mouse, without a Tab in between. Chromium
 * matches `:focus-visible` from that Escape on, but Slack doesn't take it for keyboard use: a menu,
 * table or confirm dialog the mouse opened gives its button the focus back without the button's
 * tooltip. Arrow keys inside the menu don't change that; Tab does (Block Kit Builder, 2 January
 * 2027: charts, images and icon buttons).
 */
let mouse = false;
let escape = false;
let watchers = 0;

export const escapedAfterMouse = () => mouse && escape;

function onPointerDown() {
  mouse = true;
  escape = false;
}

function onKeyDown(event: KeyboardEvent) {
  escape = event.key === "Escape";
  if (event.key === "Tab") mouse = false;
}

/** Follows the page's keys and presses, with one pair of listeners however many tooltips watch. */
export function watchKeys(): () => void {
  if (watchers++ === 0) {
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
  }
  return () => {
    if (--watchers > 0) return;
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
    mouse = false;
    escape = false;
  };
}
