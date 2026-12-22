import { describe, expect, it } from "bun:test";
import { cp, mkdtemp, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pageAssets } from "../interaction/harness";
import { PACKAGE } from "../paths";
import { bundle } from "./renderer";

const RENDER_PAGE = join(import.meta.dir, "page.tsx");

// A grammar's scope name: in the script exactly when Shiki's grammars were bundled with it.
const PYTHON_GRAMMAR = '"source.python"';

const page = (libRoot: string) =>
  Promise.all(
    ["page.tsx", "page.css"].map((entry) =>
      bundle(join(import.meta.dir, entry), libRoot, { paths: false }),
    ),
  );

describe("bundle", () => {
  it("leaves Shiki's grammars out of the interaction harness's script", async () => {
    const [script] = await pageAssets();
    expect(script).not.toContain(PYTHON_GRAMMAR);
    // Before #534 the harness script was 1.34 MB; with every grammar it was 9.8 MB.
    expect(script.length).toBeLessThan(3_000_000);
  }, 60_000);

  it("keeps them for the renderer, whose code blocks are highlighted", async () => {
    expect(await bundle(RENDER_PAGE, PACKAGE)).toContain(PYTHON_GRAMMAR);
  }, 60_000);

  // render-diff.ts renders one side when both bundles are the same.
  it("gives the same page for the same source in another checkout, and another one after a change", async () => {
    const copy = await mkdtemp(join(tmpdir(), "block-kit-copy-"));
    await cp(join(PACKAGE, "src"), join(copy, "src"), { recursive: true });
    await cp(join(PACKAGE, "package.json"), join(copy, "package.json"));
    // Its dependencies resolve from the copy, as they do in a checkout of its own.
    await symlink(resolve(PACKAGE, "node_modules"), join(copy, "node_modules"));
    const [script, style] = await page(PACKAGE);
    const [sameScript, sameStyle] = await page(copy);
    // Compared first: a failing toBe would print 10 MB.
    expect(sameScript === script).toBe(true);
    expect(sameStyle === style).toBe(true);

    const divider = join(copy, "src/blocks/Divider.tsx");
    await Bun.write(divider, (await Bun.file(divider).text()).replaceAll("sbk-", "sbk-x-"));
    const [changedScript, unchangedStyle] = await page(copy);
    expect(changedScript === script).toBe(false);
    expect(unchangedStyle === style).toBe(true);
  }, 60_000);
});
