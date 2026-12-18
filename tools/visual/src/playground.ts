/**
 * Whether the playground at a URL is this checkout's: ours is rendered with its code, so another
 * worktree's playground on the same port would check the wrong package. Vite's dev server serves a
 * file under `/@fs/<absolute path>` only inside its own workspace, so it answers for this
 * checkout's index.html only when it runs from this checkout.
 */
import { join } from "node:path";
import { ROOT } from "./paths";

/** Why the playground at `base` can't render ours, or undefined when it's this checkout's. */
export async function checkPlayground(base: string): Promise<string | undefined> {
  const own = new URL(`/@fs${join(ROOT, "apps/playground/index.html")}`, base);
  let response: Response;
  try {
    response = await fetch(own);
  } catch {
    return `nothing answers at ${base}: start the playground (bun run --cwd apps/playground dev)`;
  }
  if (response.ok) return undefined;
  return `the playground at ${base} doesn't serve this checkout (${ROOT}): start this one's, or pass another --base`;
}
