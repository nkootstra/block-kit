import { useBlockKitConfig } from "../context";
import type { Json } from "../types";

/**
 * Whether the person looking may see an element. Slack leaves out one whose `visible_to_user_ids`
 * don't name them (extra/actions/labelled, extra/actions/for-others), but not a button in a data
 * table's cell (extra/fidelity/data-table/action-cells-for-others). Only the app knows who is
 * looking: until it passes `identity.user`, every element shows.
 */
export function useVisibleTo(): (element: Json) => boolean {
  const viewer = useBlockKitConfig().identity.user?.id;
  return (element) =>
    viewer === undefined ||
    !Array.isArray(element.visible_to_user_ids) ||
    element.visible_to_user_ids.includes(viewer);
}
