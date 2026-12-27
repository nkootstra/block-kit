/**
 * The Fidelity page's numbers as Markdown, for the page's agent-facing copies (`/fidelity.md`,
 * llms-full.txt, the MCP server): blume.config.ts registers `fidelityMarkdown` as the `<Fidelity>`
 * serializer, which would otherwise leave the bare tag there. Says what components/Fidelity.astro
 * shows, from the same `generated/fidelity.json` (scripts/fidelity.ts), with the same formatting.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PublicReport, Variant } from "../../../tools/visual/src/fidelity/public.ts";

/** What scripts/fidelity.ts writes to `generated/fidelity.json`. */
export interface FidelityData {
  report: PublicReport;
  variants: readonly Variant[];
  labels: Record<Variant, string>;
  tolerance: number;
  docs: Record<string, string>;
}

export type Part = "summary" | "baseline" | "types" | "gaps";
export type Kind = "block" | "element" | "rich-text";

export const n = (value: number) => value.toLocaleString("en-US");

/** ` (98.5%)`, rounded down so nearly all never reads as all; empty when there's nothing to count. */
export const pct = (have: number, of: number) =>
  of === 0 ? "" : ` (${(Math.floor((have / of) * 1000) / 10).toLocaleString("en-US")}%)`;

/** `2026-12-07` as `December 7, 2026`. */
export const day = (iso: string | null) =>
  iso
    ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
        dateStyle: "long",
        timeZone: "UTC",
      })
    : "never";

/**
 * Why fewer captures have a pixel mismatch than were compared: Block Kit Builder doesn't check a
 * modal's inputs, so its capture of a submitted one lacks the errors we draw. Empty without any.
 */
export const textOnlyNote = (count: number) =>
  count === 0
    ? ""
    : ` ${n(count)} ${count === 1 ? "capture shows" : "captures show"} a submitted modal and ${count === 1 ? "is" : "are"} compared for text only: Slack's preview leaves out the errors that Slack, and this package, show there.`;

/** The column headings of the per-type tables. */
export const HEADINGS: Record<Variant, string> = {
  light: "Light",
  dark: "Dark",
  mobile: "Mobile",
  "mobile+dark": "Mobile dark",
  open: "Opened",
  scrolled: "Scrolled",
  hover: "Hover",
  focus: "Focus",
};

/** A type's name in the tables: a rich text element without its `rich_text.` prefix. */
export const typeLabel = (t: { id: string; kind: string }) =>
  t.kind === "rich-text" ? t.id.slice("rich_text.".length) : t.id;

/** A missing capture's name, with the light state spelled out. */
export const missingLabel = (name: string) => (name.includes("@") ? name : `${name} (light)`);

/** The Markdown for one `<Fidelity part kind />`. */
export function fidelityToMarkdown(data: FidelityData, part: Part, kind: Kind = "block"): string {
  const { report, variants, tolerance, docs } = data;
  const { coverage, pixels, text } = report;
  if (part === "summary") {
    return [
      `- **${n(report.references)}** captures of Slack's own rendering, of ${n(report.fixtures)} payloads`,
      `- Last captured **${day(report.captured.last)}** (${n(report.captured.onLast)} that day); the first on ${day(report.captured.first)}`,
      `- **${n(coverage.states.have)} of ${n(coverage.states.expected)}** expected states captured${pct(coverage.states.have, coverage.states.expected)}: light, dark, mobile, opened and scrolled`,
      `- **${n(coverage.input.have)} of ${n(coverage.input.expected)}** hover and focus states captured${pct(coverage.input.have, coverage.input.expected)}`,
      `- **${n(coverage.recordings.have)} of ${n(coverage.recordings.expected)}** interactive payloads with the action payload Slack sent recorded${pct(coverage.recordings.have, coverage.recordings.expected)}`,
      `- **${n(coverage.behaviour.have)} of ${n(coverage.behaviour.expected)}** behavior probes (keyboard, clicks, focus) with what Slack did recorded${pct(coverage.behaviour.have, coverage.behaviour.expected)}`,
    ].join("\n");
  }
  if (part === "baseline") {
    return [
      `- **${n(pixels.zero)} of ${n(pixels.scored)}** captures at 0.00% pixel mismatch${pct(pixels.zero, pixels.scored)}`,
      `- **${n(pixels.underOne)} of ${n(pixels.scored)}** captures at or under 1% mismatch${pct(pixels.underOne, pixels.scored)}`,
      pixels.worst
        ? `- **${pixels.worst.mismatch.toFixed(2)}%** is the largest mismatch recorded, in \`${pixels.worst.reference}\``
        : "- No mismatch recorded",
      `- **${n(text.clean)} of ${n(text.checked)}** captures whose text runs match Slack's in position, width, font and color${pct(text.clean, text.checked)}`,
      "",
      `A pull request fails when any capture's mismatch grows by more than ${tolerance} percentage points, or a capture gains a text-run finding.${textOnlyNote(report.textOnly)}`,
    ].join("\n");
  }
  if (part === "types") {
    const header = ["Type", "Payloads", ...variants.map((v) => HEADINGS[v]), "At 0.00%"];
    const rows = report.types
      .filter((t) => t.kind === kind)
      .map((t) => {
        const name = docs[t.id] ? `[\`${typeLabel(t)}\`](${docs[t.id]})` : `\`${typeLabel(t)}\``;
        if (t.fixtures === 0) {
          const why = t.notCapturable[0]
            ? `Not captured: ${t.notCapturable[0].reason}.`
            : "No payload yet, so not compared.";
          return [name, "0", why, ...variants.slice(1).map(() => ""), ""];
        }
        return [
          name,
          n(t.fixtures),
          ...variants.map((v) => {
            const c = t.variants[v];
            if (c.expected === 0) return "–";
            return c.have < c.expected ? `**${c.have} of ${c.expected}**` : `${c.have} ✓`;
          }),
          t.pixels.scored === 0 ? "–" : `${n(t.pixels.zero)} of ${n(t.pixels.scored)}`,
        ];
      });
    return [header, header.map(() => "---"), ...rows]
      .map((cells) => `| ${cells.join(" | ")} |`)
      .join("\n");
  }
  const missing =
    variants
      .filter((v) => report.missing[v] > 0)
      .map((v) => `${HEADINGS[v].toLowerCase()} ${n(report.missing[v])}`)
      .join(", ") || "none";
  return [
    `Of the expected states, these have no capture yet: ${missing}. Another ${n(report.missing.notCapturable)} belong to payloads Block Kit Builder can't render, listed below. Of the hover and focus states, ${n(coverage.input.expected - coverage.input.have)} have no capture yet.`,
    "",
    "### What Block Kit Builder can't show",
    "",
    ...report.notCapturable.map((x) => `- \`${x.fixture}\`: ${x.reason}.`),
    "",
    "### Missing captures per type",
    "",
    ...report.types
      .filter((t) => t.missing.length > 0)
      .map(
        (t) =>
          `- \`${typeLabel(t)}\` (${n(t.missing.length)}): ${t.missing.map((m) => `\`${missingLabel(m)}\``).join(", ")}`,
      ),
  ].join("\n");
}

const PARTS = new Set<string>(["summary", "baseline", "types", "gaps"]);
const KINDS = new Set<string>(["block", "element", "rich-text"]);

/**
 * The `<Fidelity>` serializer (blume.config.ts `agents.markdownComponents`). Reads the generated
 * data when a page is downleveled, so loading the config doesn't need it; null leaves the tag as it
 * is for props it doesn't know.
 */
export function fidelityMarkdown({ props }: { props: Record<string, unknown> }): string | null {
  const part = String(props.part);
  const kind = String(props.kind ?? "block");
  if (!PARTS.has(part) || !KINDS.has(kind)) return null;
  const data = JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "generated", "fidelity.json"), "utf8"),
  ) as FidelityData;
  return fidelityToMarkdown(data, part as Part, kind as Kind);
}
