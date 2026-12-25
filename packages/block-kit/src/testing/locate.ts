import { asRead, click, textOf as shownText } from "./dom";

/** A block or element in a payload: any JSON object. */
export type Json = Record<string, unknown>;

/**
 * What an interaction or query acts on: an element's `action_id`, or an object naming it by
 * `actionId`, `blockId` and/or `label`. A string that's no `action_id` is tried as a label next,
 * then as a `block_id`. `{ blockId }` alone names the whole block.
 *
 * A label is what the user reads on the element: a button's text, its `accessibility_label`, an
 * input block's label or a select's placeholder. It's written as in the payload, or as it's drawn,
 * the way `getText()` reads it.
 */
export type Target = string | { actionId?: string; blockId?: string; label?: string };

/** Where an element sits in its block, which decides where it renders. An `index` counts what's drawn. */
type Slot =
  | { kind: "actions"; index: number }
  | { kind: "context_actions"; index: number }
  | { kind: "accessory" }
  | { kind: "auth_provider" }
  | { kind: "input" }
  | { kind: "card"; index: number }
  /** A button in a data table: its row in the payload, the header being 0, and its column. */
  | { kind: "cell"; row: number; column: number };

/**
 * One step from a block down to a block it holds: by `block_id`, as blocks render with
 * `data-block-id`, or by position for a carousel's cards, which render without one.
 */
interface Step {
  id: string;
  /** The card's position in its carousel. */
  item?: number;
}

/** A block or element found in the payload, with the blocks leading to it. */
export interface Hit {
  /** The `block_id` of each block from the top level down to the one holding the hit. */
  path: string[];
  steps: Step[];
  block: Json;
  element?: Json;
  slot?: Slot;
  /** In a branch of a condition block that doesn't render. */
  hidden?: boolean;
  /** The user looking, when the element is left out because it's for someone else. */
  leftOutFor?: string;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function objects(value: unknown): Json[] {
  return Array.isArray(value)
    ? value.filter((v): v is Json => typeof v === "object" && v !== null && !Array.isArray(v))
    : [];
}

function textOf(value: unknown): string | undefined {
  return typeof value === "object" && value !== null ? str((value as Json).text) : undefined;
}

/**
 * The blocks a `layout` block holds, across its rows, as blocks/layoutItems.ts numbers them. This
 * entry can't import the renderer's modules.
 */
function layoutBlocks(block: Json): Json[] {
  if (block.type !== "layout") return [];
  return objects(block.rows)
    .flatMap((row) => objects(row.items))
    .flatMap((item) => objects([item.block]));
}

/**
 * The button or menu an `auth_provider` block draws, which its payload doesn't hold. As
 * blocks/authProviderElement.ts decides; this entry can't import the renderer's modules.
 */
function authProviderElement(block: Json): Json {
  const isConnected = block.is_connected === true;
  const text = { type: "plain_text", text: isConnected ? "Disconnect" : "Connect" };
  const accessory = isConnected ? objects([block.accessory])[0] : undefined;
  if (!accessory) {
    const action_id = isConnected ? "auth_provider_disconnect" : "auth_provider_connect";
    return { type: "button", action_id, text };
  }
  const value = "auth_provider_disconnect";
  const own = objects(accessory.options).filter(
    (option) => textOf(option.text) !== undefined && option.value !== value,
  );
  return { ...accessory, type: "overflow", options: [{ text, value }, ...own.slice(0, 4)] };
}

/**
 * Whether the user `viewer` may see an element, as elements/useVisibleTo.ts decides; this entry
 * can't import the renderer's modules, so a test keeps the two equal.
 */
export function isVisibleTo(element: Json, viewer: string | undefined): boolean {
  const ids = element.visible_to_user_ids;
  return viewer === undefined || !Array.isArray(ids) || ids.length === 0 || ids.includes(viewer);
}

/**
 * The places whose blocks leave out an element for someone else. The others draw it for everyone,
 * as Slack does in an input block and in a data table's cell.
 */
const LEAVES_OUT = new Set<Slot["kind"]>(["actions", "context_actions", "accessory", "card"]);

/** A card's buttons in the order blocks/Card.tsx draws them. */
function cardButtons(actions: Json[]): Json[] {
  const place = ({ style }: Json) => (style === "danger" ? 0 : style === "primary" ? 2 : 1);
  return actions
    .filter(({ type }) => type === "button" || type === "workflow_button")
    .sort((a, b) => place(a) - place(b));
}

/**
 * Whether a condition's case matches, as blocks/Condition.tsx decides: the renderer is Slack's
 * desktop client, so only `client` conditions on `desktop` hold.
 */
function caseMatches(branch: Json): boolean {
  return objects(branch.conditions).every((condition) => {
    if (condition.type !== "client") return false;
    const isDesktop = condition.value === "desktop";
    return condition.op === "!=" ? !isDesktop : isDesktop;
  });
}

/**
 * The lists of blocks a block holds, each numbered from 0 as it renders, and whether it renders: a
 * container's or callout's children, a layout's items, an unknown block's fallback, and each of a condition's
 * branches, of which only the first matching case (else `default`) renders.
 */
function childLists(block: Json): Array<{ blocks: Json[]; shown: boolean }> {
  const cases = objects(block.cases);
  const matched = cases.findIndex(caseMatches);
  return [
    { blocks: objects(block.child_blocks), shown: true },
    { blocks: layoutBlocks(block), shown: true },
    // A layout draws its rows, never its fallback.
    { blocks: block.type === "layout" ? [] : objects(block.fallback), shown: true },
    ...cases.map((c, i) => ({ blocks: objects(c.blocks), shown: i === matched })),
    { blocks: objects(block.default), shown: matched < 0 },
  ].filter((list) => list.blocks.length > 0);
}

/** Every block and element in `blocks`, depth first, in payload order, as the user `viewer` sees them. */
export function walk(blocks: unknown, viewer?: string): Hit[] {
  const hits: Hit[] = [];
  const isShown = (element: Json) => isVisibleTo(element, viewer);
  const visit = (block: Json, steps: Step[], hidden: boolean) => {
    const path = steps.map((s) => s.id);
    hits.push({ path, steps, block, hidden });
    const add = (element: Json | undefined, slot: Slot) => {
      if (!element) return;
      const leftOutFor = LEAVES_OUT.has(slot.kind) && !isShown(element) ? viewer : undefined;
      hits.push({ path, steps, block, element, slot, hidden, leftOutFor });
    };
    if (block.type === "actions" || block.type === "context_actions") {
      const kind = block.type;
      const elements = objects(block.elements);
      const drawn = elements.filter(isShown);
      for (const e of elements) add(e, { kind, index: drawn.indexOf(e) });
    } else if (block.type === "section") {
      add(objects([block.accessory])[0], { kind: "accessory" });
    } else if (block.type === "auth_provider") {
      add(authProviderElement(block), { kind: "auth_provider" });
    } else if (block.type === "input") {
      add(objects([block.element])[0], { kind: "input" });
    } else if (block.type === "card") {
      const actions = objects(block.actions);
      const drawn = cardButtons(actions.filter(isShown));
      for (const e of actions) add(e, { kind: "card", index: drawn.indexOf(e) });
    } else if (block.type === "data_table") {
      // The header, row 0, shows a button's label as text.
      list(block.rows).forEach((cells, row) => {
        if (row === 0) return;
        list(cells).forEach((cell, column) => {
          const { type, element } = objects([cell])[0] ?? {};
          const button = type === "action_cell" ? objects([element])[0] : undefined;
          if (button?.type === "button") add(button, { kind: "cell", row, column });
        });
      });
    }
    for (const list of childLists(block)) {
      list.blocks.forEach((child, i) =>
        visit(
          child,
          [...steps, { id: str(child.block_id) ?? `${steps.at(-1)!.id}-${i}` }],
          hidden || !list.shown,
        ),
      );
    }
    if (block.type === "carousel") {
      // A carousel's cards use the id their actions carry, without a data-block-id of their own.
      objects(block.elements).forEach((card, i) =>
        visit(
          card,
          [...steps, { id: str(card.block_id) ?? `carousel-card-${i}`, item: i }],
          hidden,
        ),
      );
    }
  };
  objects(blocks).forEach((block, i) =>
    visit(block, [{ id: str(block.block_id) ?? `block-${i}` }], false),
  );
  return hits;
}

/** The labels a user could name an element by. */
function labelsOf(hit: Hit): string[] {
  const element = hit.element;
  if (!element) return [];
  return [
    textOf(element.text),
    str(element.accessibility_label),
    textOf(element.placeholder),
    hit.slot?.kind === "input" ? textOf(hit.block.label) : undefined,
  ].filter((label): label is string => label !== undefined);
}

/** The names an element shows on the page: a button's cut text, a field's label and placeholder. */
function drawnLabels(root: HTMLElement, hit: Hit): string[] {
  const node = hit.element && nodeOf(root, hit);
  if (!node) return [];
  const button = node.matches(".sbk-button") ? node : node.querySelector(".sbk-button");
  const field = node.querySelector<HTMLInputElement>("input[placeholder], textarea[placeholder]");
  const label =
    hit.slot?.kind === "input"
      ? own(blockNode(root, hit)!, ".sbk-input__label")[0]
      : node.querySelector(".sbk-select__placeholder");
  return [button && shownText(button), field?.placeholder, label && shownText(label)]
    .filter((text) => typeof text === "string")
    .map(asRead);
}

/**
 * The hits `label` names: those with that text in the payload, else those that read the same, else
 * those that show it on the page.
 */
function labelled(hits: Hit[], label: string, root: HTMLElement): Hit[] {
  const read = asRead(label);
  if (read === "") return hits.filter((h) => labelsOf(h).includes(label));
  for (const matches of [
    (h: Hit) => labelsOf(h).includes(label),
    (h: Hit) => labelsOf(h).some((own) => asRead(own) === read),
    (h: Hit) => drawnLabels(root, h).includes(read),
  ]) {
    const found = hits.filter(matches);
    if (found.length > 0) return found;
  }
  return [];
}

function describe(hit: Hit): string {
  const where = `block ${hit.path.join(" > ")}`;
  if (!hit.element) return `the ${String(hit.block.type)} ${where}`;
  return `the ${String(hit.element.type)} "${str(hit.element.action_id) ?? "(no action_id)"}" in ${where}`;
}

export function describeTarget(target: Target): string {
  if (typeof target === "string") return `"${target}"`;
  return Object.entries(target)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k} "${String(v)}"`)
    .join(", ");
}

/**
 * The one block or element `target` names in `blocks`, drawn in `root` for the user `viewer`. When
 * several match, only the rendered ones count, or else those a user can bring in sight: a condition
 * block often repeats an element in a case and its default, and a message can hold one button for
 * some people and another for the rest. Throws when nothing matches or more than one thing does, listing what it found.
 */
export function find(
  blocks: unknown,
  target: Target,
  root: HTMLElement,
  viewer: string | undefined,
): Hit {
  const hits = walk(blocks, viewer);
  const elements = hits.filter((h) => h.element);
  let matches: Hit[];
  if (typeof target === "string") {
    matches = elements.filter((h) => h.element?.action_id === target);
    if (matches.length === 0) matches = elements.filter((h) => labelsOf(h).includes(target));
    if (matches.length === 0) matches = hits.filter((h) => !h.element && h.path.at(-1) === target);
    // Last, so that a block_id is never taken for text that only reads the same.
    if (matches.length === 0) matches = labelled(elements, target, root);
  } else {
    const { actionId, blockId, label } = target;
    if (actionId === undefined && label === undefined) {
      matches = hits.filter((h) => !h.element && h.path.at(-1) === blockId);
    } else {
      matches = elements.filter(
        (h) =>
          (actionId === undefined || h.element?.action_id === actionId) &&
          (blockId === undefined || h.path.at(-1) === blockId),
      );
      if (label !== undefined) matches = labelled(matches, label, root);
    }
  }
  if (matches.length > 1) {
    const seen = matches.filter((h) => h.leftOutFor === undefined);
    // None of them shows, so which one it is makes no difference.
    matches = seen.length > 0 ? seen : matches.slice(0, 1);
    const shown = matches.filter((h) => blockNode(root, h) !== undefined);
    const reachable = matches.filter((h) => !h.hidden);
    if (shown.length > 0) matches = shown;
    else if (reachable.length > 0) matches = reachable;
  }
  if (matches.length === 1) return matches[0]!;
  const ids = elements.map((h) => str(h.element?.action_id)).filter(Boolean);
  if (matches.length === 0) {
    throw new Error(
      `No element matches ${describeTarget(target)}. The action_ids on this surface: ${
        ids.length > 0 ? ids.join(", ") : "none"
      }.`,
    );
  }
  throw new Error(
    `${matches.length} elements match ${describeTarget(target)}: ${matches.map(describe).join("; ")}. Name one with { actionId, blockId }.`,
  );
}

/** What owns a node: the nearest block, or carousel card, around it. */
const OWNER = "[data-block-id], .sbk-carousel__item";

/** The `[data-block-id]` nodes in `scope` whose nearest owner above them is `parent`. */
function blockNodes(scope: HTMLElement, parent: HTMLElement | null): HTMLElement[] {
  return [...scope.querySelectorAll<HTMLElement>("[data-block-id]")].filter((node) => {
    const above = node.parentElement?.closest<HTMLElement>(OWNER) ?? null;
    return parent ? above === parent : above === null || !scope.contains(above);
  });
}

/** The nodes matching `selector` in `owner` that belong to it, not to a block or card in it. */
function own(owner: HTMLElement, selector: string): HTMLElement[] {
  return [...owner.querySelectorAll<HTMLElement>(selector)].filter(
    (node) => node.closest(OWNER) === owner,
  );
}

/** Whether a node is in a closed container, where a view keeps the content on the page, hidden. */
export function isCollapsed(node: HTMLElement): boolean {
  return node.closest(".sbk-collapse[inert]") !== null;
}

/**
 * The rendered node of the block (or carousel card) the hit is in, or undefined when it isn't
 * rendered or is in a collapsed container.
 */
export function blockNode(root: HTMLElement, hit: Hit): HTMLElement | undefined {
  // A condition's other branches can hold blocks with the same ids as the one it renders.
  if (hit.hidden) return undefined;
  let parent: HTMLElement | null = null;
  for (const step of hit.steps) {
    const next = stepInto(root, parent, step);
    if (!next) return undefined;
    parent = next;
  }
  return parent && !isCollapsed(parent) ? parent : undefined;
}

/** Presses the header of each collapsed container around the hit, from the outside in. */
async function openContainers(root: HTMLElement, hit: Hit): Promise<void> {
  if (hit.hidden) return;
  let parent: HTMLElement | null = null;
  for (const step of hit.steps.slice(0, -1)) {
    const next = stepInto(root, parent, step);
    if (!next) return;
    const header = own(next, '.sbk-container__header--button[aria-expanded="false"]')[0];
    if (header) await click(header);
    parent = next;
  }
}

/** The block (or carousel card) `step` names under `parent`, or the top level when it's null. */
function stepInto(
  root: HTMLElement,
  parent: HTMLElement | null,
  step: Step,
): HTMLElement | undefined {
  if (step.item !== undefined && parent) {
    return [...parent.querySelectorAll<HTMLElement>(".sbk-carousel__item")].filter(
      (item) => item.parentElement?.closest(OWNER) === parent,
    )[step.item];
  }
  return blockNodes(root, parent).find((node) => node.getAttribute("data-block-id") === step.id);
}

/**
 * The rendered node of the hit: its block's node, or the wrapper the element renders in. Undefined
 * when it isn't rendered, such as a block a condition left out, or when it's in a collapsed
 * container or past an actions block's fifth element, which {@link expand} shows.
 */
export function nodeOf(root: HTMLElement, hit: Hit): HTMLElement | undefined {
  const block = blockNode(root, hit);
  const slot = hit.slot;
  if (!block || !slot) return block;
  if (hit.leftOutFor !== undefined) return undefined;
  switch (slot.kind) {
    case "actions":
      // The "+ N more" button sits in a wrapper of its own, which is no element.
      return own(block, ".sbk-actions__action").filter(
        (wrapper) => !wrapper.querySelector(".sbk-actions__more"),
      )[slot.index];
    case "context_actions":
      return own(block, ".sbk-context-actions__item")[slot.index];
    case "accessory":
      return own(block, ".sbk-section__accessory")[0];
    case "auth_provider":
      return own(block, ".sbk-auth-provider > .sbk-button, .sbk-auth-provider > .sbk-overflow")[0];
    case "input":
      return own(block, ".sbk-input__element")[0];
    case "card":
      return own(block, ".sbk-card__actions .sbk-button")[slot.index];
    case "cell":
      return own(
        block,
        `[data-row="${slot.row}"] > [aria-colindex="${slot.column + 1}"] .sbk-data-table__cell-action`,
      )[0];
  }
}

/** Why a hit that has no node isn't rendered, as the end of "… isn't rendered". */
export function whyNotRendered(root: HTMLElement, hit: Hit): string {
  if (hit.leftOutFor !== undefined) {
    return `: its visible_to_user_ids don't name "${hit.leftOutFor}", the user in identity.`;
  }
  return blockNode(root, hit) ? "." : ": its block isn't.";
}

/**
 * {@link nodeOf}, first opening the collapsed containers around the element, pressing an actions
 * block's "+ N more" button when the element is one it hides, or going through a data table's pages
 * to the one its row is on, as a user would. Throws when the hit isn't rendered.
 */
export async function expand(root: HTMLElement, hit: Hit): Promise<HTMLElement> {
  if (hit.leftOutFor !== undefined) {
    throw new Error(`${describe(hit)} isn't rendered${whyNotRendered(root, hit)}`);
  }
  await openContainers(root, hit);
  const block = blockNode(root, hit);
  if (!block) throw new Error(`Block ${hit.path.join(" > ")} isn't rendered.`);
  const more = hit.slot?.kind === "actions" ? own(block, ".sbk-actions__more")[0] : undefined;
  if (more && !nodeOf(root, hit)) await click(more);
  if (hit.slot?.kind === "cell") await turnToPageOf(root, block, hit);
  const found = nodeOf(root, hit);
  if (!found) throw new Error(`${describe(hit)} isn't rendered.`);
  return found;
}

/** Goes through a data table's pages, from the first one, until the hit's row shows. */
async function turnToPageOf(root: HTMLElement, table: HTMLElement, hit: Hit): Promise<void> {
  const press = async (name: string) => {
    const button = own(table, `.sbk-data-table__page-nav[aria-label="${name}"]`)[0];
    if (!button || button.getAttribute("aria-disabled") === "true") return false;
    await click(button);
    return true;
  };
  if (nodeOf(root, hit)) return;
  while (await press("Previous page"));
  while (!nodeOf(root, hit) && (await press("Next page")));
}
