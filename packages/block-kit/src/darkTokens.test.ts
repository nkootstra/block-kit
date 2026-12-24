import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

/** The custom properties `selector`'s rule in Message.css sets, with their values. */
function tokens(selector: string): string[] {
  const css = readFileSync(join(__dirname, "Message.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const start = css.indexOf(`${selector} {`);
  const rule = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return [...rule.matchAll(/(--sbk-[\w-]+):\s*([^;]+);/g)]
    .map(([, name = "", value = ""]) => `${name}: ${value.replace(/\s+/g, " ").trim()}`)
    .sort();
}

it("gives the dark theme the same colors by the system's setting and by data-theme", () => {
  const bySystem = tokens(':root:not([data-theme="light"])');
  expect(bySystem.length).toBeGreaterThan(50);
  expect(tokens('[data-theme="dark"]')).toEqual(bySystem);
});
