import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every image the package draws takes its URL from a payload, a prop or a resolver, none of which
 * it wrote. `imageUrl` (safeUrl.ts) is the one place that decides what an `<img>` may load, so a
 * `src`, `poster` or `srcSet` is either `imageUrl(…)` itself or a local declared from `imageUrl(…)`
 * or `safeUrl(…)`.
 *
 * This reads the source, so it has limits: it sees JSX attributes in `.tsx` files, not a URL put
 * in a style or passed on through another component's props, and it takes a local by its name,
 * wherever in the file it was declared. The rendering tests cover what each component does with an
 * unsafe URL; this catches the new `<img>` nobody wrote such a test for.
 */
const SRC = import.meta.dirname;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith(".tsx") && !/\.test\.|test-cases/.test(entry.name) ? [path] : [];
  });
}

function unchecked(source: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(/\b(?:src|poster|srcSet)=\{([^}]*)\}/g)) {
    const expression = match[1]!.trim();
    if (/\bimageUrl\(/.test(expression)) continue;
    const declared =
      /^\w+$/.test(expression) &&
      new RegExp(`\\b(const|let) ${expression} =[^;]*\\b(imageUrl|safeUrl)\\(`).test(source);
    if (!declared) found.push(expression);
  }
  return found;
}

describe("image sources", () => {
  it("recognises a checked and an unchecked src", () => {
    expect(unchecked("<img src={imageUrl(a.url)} />")).toEqual([]);
    expect(
      unchecked(
        "const icon = el.id ? imageUrl(r(el.id)?.iconUrl) : undefined;\n<img src={icon} />",
      ),
    ).toEqual([]);
    expect(unchecked("const icon = r(el.id)?.iconUrl;\n<img src={icon} />")).toEqual(["icon"]);
    expect(unchecked("<img src={profile.avatarUrl} />")).toEqual(["profile.avatarUrl"]);
    expect(unchecked("<video poster={json.thumbnail_url} />")).toEqual(["json.thumbnail_url"]);
  });

  it("go through imageUrl in every component", () => {
    const problems = sources(SRC).flatMap((file) =>
      unchecked(readFileSync(file, "utf8")).map(
        (expression) => `${relative(SRC, file)}: src={${expression}} isn't checked by imageUrl()`,
      ),
    );
    expect(problems).toEqual([]);
  });
});
