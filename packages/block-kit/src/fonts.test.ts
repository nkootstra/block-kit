import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const css = readFileSync(join(root, "fonts/fonts.css"), "utf8");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  files: string[];
  exports: Record<string, string>;
};

describe("fonts.css", () => {
  it("declares the five faces Slack-Lato has in Slack's Builder", () => {
    const faces = [...css.matchAll(/@font-face \{([^}]*)\}/g)].map(([, body = ""]) => ({
      family: /font-family: "([^"]+)"/.exec(body)?.[1],
      weight: /font-weight: (\d+)/.exec(body)?.[1],
      style: /font-style: (\w+)/.exec(body)?.[1],
    }));
    expect(faces).toEqual([
      { family: "Slack-Lato", weight: "400", style: "normal" },
      { family: "Slack-Lato", weight: "700", style: "normal" },
      { family: "Slack-Lato", weight: "900", style: "normal" },
      { family: "Slack-Lato", weight: "400", style: "italic" },
      { family: "Slack-Lato", weight: "700", style: "italic" },
    ]);
  });

  it("points at font files that exist", () => {
    const files = [...css.matchAll(/url\("\.\/([^"]+)"\)/g)].map(([, file = ""]) => file);
    expect(files).toHaveLength(5);
    for (const file of files) expect(existsSync(join(root, "fonts", file)), file).toBe(true);
  });

  it("is published and importable as @nkootstra/block-kit/fonts.css", () => {
    expect(pkg.exports["./fonts.css"]).toBe("./fonts/fonts.css");
    expect(pkg.files).toContain("fonts");
  });

  it("is the family the stylesheet asks for first", () => {
    const base = readFileSync(join(root, "src/base.css"), "utf8");
    expect(base).toMatch(/--sbk-font: "Slack-Lato"/);
  });
});
