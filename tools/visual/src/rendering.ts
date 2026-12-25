/**
 * The parts of a reference snapshot that can change how it renders, for drift.ts: two captures of
 * the same Builder rendering differ in much that no pixel shows, and drift.ts compares what's left.
 *
 * A snapshot inlines every computed style (snapshot.js), so names and ids only identify elements.
 * Left out, or made the same on both sides:
 * - generated ids: React's `_r_<n>_` prefixes, UUIDs, counters in ids and in the attributes and
 *   styles that point at one (`aria-describedby="sk-tooltip-20"`, `name="time-picker-1"`,
 *   `clip-path: url("#zr0-c0")`), and the instance id echarts stamps on a chart;
 * - the Builder's hashed marker attributes (`data-y1a="true"`, `data-c13="true"`), renamed by every
 *   Builder build;
 * - the order of attributes and of class names;
 * - `@font-face` files: only the set of families and weights is kept, so a font file rebuilt
 *   under another hash reads as the same and one gained or lost doesn't. compare.ts gives every
 *   reference the same pooled faces (fontFaces.ts), so no file of its own reaches the pixels. A
 *   capture on a Lato other than Lato 3 is refused before this compares it (drift.ts);
 * - `data-ref` numbers: snapshot.js numbers the elements the meta or a pseudo-element rule names,
 *   in document order, so one element more or less renumbers every later one. A ref becomes its
 *   target's name (`target:field-1`) or, without one, its element and occurrence
 *   (`input.c-input_text#2`), and a ref nothing names is dropped;
 * - the exact widths (`data-sbk-width`) and the window's edges (the meta's `room`), which references
 *   captured before December 2026 don't have;
 * - the meta's capture time.
 */
import { META_SCRIPT } from "./meta";

export interface Rendering {
  /** The meta without its capture time, refs as labels. */
  meta: Record<string, unknown>;
  /** Each `@font-face` as `<family> <weight>`, sorted, once each. */
  fontFaces: string[];
  /** Elements (opening and closing tags) and text, blank text included, in document order. */
  nodes: string[];
}

const ATTRIBUTE = /\s([^\s=/>]+)(?:="([^"]*)")?/g;
const REACT_ID = /_r_[0-9a-z]+_-?/g;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
/** Attributes whose value is an element id, or a list of them. */
const ID_ATTRIBUTES =
  /^(id|for|name|aria-(owns|controls|describedby|labelledby|activedescendant|details|errormessage|flowto))$/;
/** A reference to an id in an attribute or a style: `url(#zr0-c0)`, `url(&quot;#zr0-c0&quot;)`. */
const URL_REFERENCE = /url\((?:&quot;|["'])?#[^)]*\)/g;
const LINK = /^(href|xlink:href)$/;
/** The Builder's hashed marker attributes, which hold "true": `data-y1a`, `data-mbog`. */
const MARKER = /^data-[a-z0-9]{3,4}$/;
const FONT_FACE = /@font-face\s*\{([^}]*)\}\s*/g;

function value(name: string, raw: string): string {
  const v = raw
    .replace(REACT_ID, "")
    .replace(UUID, "uuid")
    .replace(URL_REFERENCE, (url) => url.replace(/\d+/g, "N"));
  if (ID_ATTRIBUTES.test(name) || (LINK.test(name) && v.startsWith("#")))
    return v.replace(/\d+/g, "N");
  if (name === "class") return v.split(/\s+/).filter(Boolean).toSorted().join(" ");
  return v;
}

/** An opening tag with its attributes sorted and its ids made the same; `ref` labels a data-ref. */
function tag(open: string, ref: (number: string) => string | undefined): string {
  const name = /^<([^\s/>]+)/.exec(open)![1]!;
  const attributes: string[] = [];
  for (const [, key, raw] of open.slice(name.length + 1).matchAll(ATTRIBUTE)) {
    if (key === "_echarts_instance_" || key === "data-sbk-width") continue;
    if (MARKER.test(key!) && raw === "true" && key !== "data-ref") continue;
    if (raw === undefined) {
      attributes.push(key!);
      continue;
    }
    const v = key === "data-ref" ? ref(raw) : value(key!, raw);
    if (v !== undefined) attributes.push(`${key}="${v}"`);
  }
  return `<${name}${attributes
    .toSorted()
    .map((a) => ` ${a}`)
    .join("")}>`;
}

function declarations(text: string): Map<string, string> {
  const decls = new Map<string, string>();
  for (const part of text.split(";")) {
    const colon = part.indexOf(":");
    if (colon > 0) decls.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim());
  }
  return decls;
}

const unquote = (family: string) => family.replace(/^["']|["']$/g, "");

const keys = (o: unknown) => (o && typeof o === "object" ? Object.keys(o) : []);

/** The refs the meta or a pseudo-element rule names; the others identify nothing. */
function namedRefs(meta: Record<string, unknown>, body: string): Set<string> {
  const refs = new Set([...keys(meta.motion), ...keys(meta.stateStyles)]);
  for (const ref of Object.values((meta.targets ?? {}) as Record<string, unknown>))
    refs.add(String(ref));
  for (const list of [meta.scrollers, meta.hiddenScrollers, meta.scrolledDown])
    if (Array.isArray(list)) for (const s of list as { ref?: unknown }[]) refs.add(String(s.ref));
  for (const [, ref] of body.matchAll(/\[data-ref="(\d+)"\]/g)) refs.add(ref!);
  return refs;
}

/** What `html` renders, without what changes from capture to capture. */
export function rendering(html: string): Rendering {
  const json = META_SCRIPT.exec(html)?.[1];
  let meta: Record<string, unknown> = {};
  try {
    meta = json === undefined ? {} : (JSON.parse(json) as Record<string, unknown>);
  } catch {
    meta = { unreadable: json };
  }
  delete meta.capturedAt;
  delete meta.room;
  const body = html.replace(META_SCRIPT, "");
  const tokens = body.match(/<[^>]*>|[^<]+/g) ?? [];

  const named = namedRefs(meta, body);
  const labels = new Map<string, string>();
  for (const [target, ref] of Object.entries((meta.targets ?? {}) as Record<string, unknown>))
    labels.set(String(ref), `target:${target}`);
  const seen = new Map<string, number>();
  for (const token of tokens) {
    const ref = /^<[^!/][^>]*\sdata-ref="(\d+)"/.exec(token)?.[1];
    if (ref === undefined || !named.has(ref) || labels.has(ref)) continue;
    const cls = /\sclass="\s*([^\s"]+)/.exec(token)?.[1];
    const element = `${/^<([^\s/>]+)/.exec(token)![1]}${cls ? `.${cls}` : ""}`;
    const n = (seen.get(element) ?? 0) + 1;
    seen.set(element, n);
    labels.set(ref, `${element}#${n}`);
  }
  const label = (ref: string) => (named.has(ref) ? (labels.get(ref) ?? ref) : undefined);
  const relabel = (o: unknown) =>
    o && typeof o === "object"
      ? Object.fromEntries(
          Object.entries(o)
            .map(([k, v]) => [label(k) ?? k, v] as const)
            .toSorted(([a], [b]) => a.localeCompare(b)),
        )
      : o;
  if (meta.motion) meta.motion = relabel(meta.motion);
  if (meta.stateStyles) meta.stateStyles = relabel(meta.stateStyles);
  if (meta.targets) meta.targets = Object.keys(meta.targets as Record<string, unknown>).toSorted();
  for (const key of ["scrollers", "hiddenScrollers", "scrolledDown"])
    if (Array.isArray(meta[key]))
      meta[key] = (meta[key] as { ref?: unknown }[]).map((s) => ({
        ...s,
        ref: label(String(s.ref)),
      }));

  const faces = new Set<string>();
  const nodes: string[] = [];
  for (const token of tokens) {
    if (token.startsWith("<!")) continue;
    if (token.startsWith("</")) nodes.push(token);
    else if (token.startsWith("<")) nodes.push(tag(token, label));
    else {
      const text = token
        .replace(FONT_FACE, (_, rule: string) => {
          const d = declarations(rule);
          faces.add(`${unquote(d.get("font-family") ?? "")} ${d.get("font-weight") ?? "400"}`);
          return "";
        })
        .replace(/\[data-ref="(\d+)"\]/g, (_, ref: string) => `[data-ref="${label(ref)}"]`);
      // A space between inline elements renders: blank text stays, as it is.
      if (text !== "") nodes.push(text);
    }
  }
  return { meta, fontFaces: [...faces].toSorted(), nodes };
}

/** Whether two snapshots render the same, as far as their markup shows. */
export function sameRendering(a: string, b: string): boolean {
  return JSON.stringify(rendering(a)) === JSON.stringify(rendering(b));
}
