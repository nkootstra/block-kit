/**
 * The docs page that covers a block or element type on the Fidelity page's tables
 * (components/Fidelity.astro). scripts/fidelity.ts keeps a path only when its page exists.
 */

/** Element types documented together on one page. */
const ELEMENT_PAGES: Record<string, string> = {
  static_select: "select-menus",
  external_select: "select-menus",
  users_select: "select-menus",
  conversations_select: "select-menus",
  channels_select: "select-menus",
  multi_static_select: "select-menus",
  multi_external_select: "select-menus",
  multi_users_select: "select-menus",
  multi_conversations_select: "select-menus",
  multi_channels_select: "select-menus",
  plain_text_input: "text-inputs",
  email_text_input: "text-inputs",
  url_text_input: "text-inputs",
  number_input: "text-inputs",
  datepicker: "date-picker",
  timepicker: "time-picker",
  datetimepicker: "datetime-picker",
};

const kebab = (type: string) => type.replaceAll("_", "-");

/** `/blocks/<type>` or `/elements/<type>`, by the type's id in tools/visual's COMPONENTS. */
export function docsPath(id: string, kind: "block" | "element" | "rich-text"): string {
  if (kind === "rich-text") return "/blocks/rich-text";
  if (kind === "block") return `/blocks/${kebab(id)}`;
  // A task card's sources are documented with the block.
  if (id === "url_source") return "/blocks/task-card";
  return `/elements/${ELEMENT_PAGES[id] ?? kebab(id)}`;
}
