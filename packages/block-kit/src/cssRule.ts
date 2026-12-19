import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The declarations of one rule in one of the package's stylesheets, for tests: jsdom doesn't apply
 * stylesheets, so a test of a style Slack changed reads the rule it lives in. `file` is relative
 * to `src`; `selector` is the rule's whole selector list, as written.
 */
export function cssRule(file: string, selector: string): string {
  const css = readFileSync(join(__dirname, file), "utf8");
  const start = css.indexOf(`\n${selector} {`);
  if (start === -1) throw new Error(`no rule \`${selector}\` in ${file}`);
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

/**
 * The declarations of every rule in one of the package's stylesheets whose selector list includes
 * `selector`, at the top level or inside an at-rule, for tests of a selector that shares a rule
 * with others.
 */
export function cssRulesWith(file: string, selector: string): string[] {
  const css = readFileSync(join(__dirname, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const found: string[] = [];
  for (const [, selectors = "", body = ""] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (selectors.split(",").some((s) => s.trim() === selector)) found.push(body);
  }
  return found;
}
