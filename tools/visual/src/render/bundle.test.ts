import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { pageAssets } from "../interaction/harness";
import { PACKAGE } from "../paths";
import { bundle } from "./renderer";

const RENDER_PAGE = join(import.meta.dir, "page.tsx");

// A grammar's scope name: in the script exactly when Shiki's grammars were bundled with it.
const PYTHON_GRAMMAR = '"source.python"';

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
});
