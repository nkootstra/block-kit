/**
 * Whether the playground at a URL is this checkout's as it is now: ours is rendered with its code,
 * so another worktree's playground on the same port, or an old build, would check the wrong
 * package. The playground's dev server says which checkout it serves (`sayCheckout` in its
 * vite.config.ts) and serves the sources as they are. A built one can't say, so it's refused.
 */
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { ROOT } from "./paths";

const START = "start this checkout's (bun run --cwd apps/playground dev), or pass its --base";

/** Why the playground at `base` can't render ours, or undefined when it's this checkout's. */
export async function checkPlayground(base: string): Promise<string | undefined> {
  let response: Response;
  try {
    response = await fetch(new URL("/__checkout", base));
  } catch {
    return `nothing answers at ${base}: start the playground (bun run --cwd apps/playground dev)`;
  }
  // A built playground answers any path with its page.
  const answer = response.ok ? await response.json().catch(() => undefined) : undefined;
  const served: unknown = answer?.playground;
  if (typeof served !== "string") {
    return `the playground at ${base} doesn't say which checkout it serves. A built one can't: it may be of older code or another checkout. Stop it and ${START}`;
  }
  const own = await realpath(join(ROOT, "apps/playground"));
  if ((await realpath(served).catch(() => served)) === own) return undefined;
  return `the playground at ${base} serves another checkout (${served}): ${START}`;
}
