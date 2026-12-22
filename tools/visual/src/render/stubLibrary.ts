import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * A stand-in for `packages/block-kit` in the renderer's tests: a directory to pass as `libRoot`
 * whose `<Message>` runs `draw`, the body of a function component given `blocks` and React's
 * `createElement` as `h`. It draws exactly what a test needs, such as a box of a known size, and
 * can leave behind what a payload can't make the real library leave (an open popover, a timer).
 * `kept` is a variable of its module, for a value that outlives a render.
 */
export async function stubLibrary(draw: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "stub-library-"));
  await mkdir(join(root, "src"));
  await writeFile(join(root, "src/styles.css"), "");
  await writeFile(
    join(root, "src/index.ts"),
    `import { createElement as h, useEffect } from "react";
let kept;
export const BlockKitProvider = ({ children }) => children;
export const View = () => null;
export function Message({ blocks }) {${draw}}
`,
  );
  return root;
}
