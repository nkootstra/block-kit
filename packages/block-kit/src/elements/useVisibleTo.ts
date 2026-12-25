import { useBlockKitConfig } from "../context";
import type { Json } from "../types";

/**
 * Whether the user `viewer` may see an element. Slack leaves out one whose `visible_to_user_ids`
 * don't name them (extra/actions/labelled, extra/actions/for-others,
 * extra/section/checkboxes-for-others, extra/context-actions/feedback-for-others), but not a button in a data table's cell
 * (extra/fidelity/data-table/action-cells-for-others) or checkboxes in an input block
 * (extra/payloads/input-for-others). An empty list names nobody to keep it for, so everyone sees it
 * (extra/actions/for-nobody). Only the app knows who is looking: until it passes `identity.user`,
 * every element shows.
 *
 * testing/locate.ts has its own copy, which a test keeps equal to this one.
 */
export function isVisibleTo(element: Json, viewer: string | undefined): boolean {
  const ids = element.visible_to_user_ids;
  return viewer === undefined || !Array.isArray(ids) || ids.length === 0 || ids.includes(viewer);
}

/** {@link isVisibleTo} for the user in the provider's `identity`. */
export function useVisibleTo(): (element: Json) => boolean {
  const viewer = useBlockKitConfig().identity.user?.id;
  return (element) => isVisibleTo(element, viewer);
}
