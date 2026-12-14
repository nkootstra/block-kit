import type { Page } from "playwright";
import { pageBackground } from "./pad";

/**
 * Gives our render page the background the reference was captured on, in both themes: the dark
 * theme leaves parts of the message transparent, and in either the 36px the Builder keeps free right
 * of a message shows it (white in light, where the playground's #f8f8f8 showed before). Returns it.
 */
export async function useReferenceBackground(page: Page, html: string) {
  const background = pageBackground(html);
  if (background) await page.addStyleTag({ content: `html,body{background:${background}}` });
  return background;
}
