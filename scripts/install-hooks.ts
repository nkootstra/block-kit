/**
 * Points git at `.githooks`, so the commit-msg hook runs. `bun install` runs this as the root
 * `prepare` script; it never fails an install.
 *
 * `core.hooksPath` lives in the repository's config, which every worktree shares, and it replaces
 * `.git/hooks`. So this only sets it where that loses nothing: not in CI, not when it already
 * points somewhere else, and not when `.git/hooks` holds hooks of your own. A branch checked out
 * without `.githooks` then simply has no hooks.
 */
import { existsSync, readdirSync } from "node:fs";

export type Decision = { set: true } | { set: false; why: string };

export function decide(state: { ci: boolean; current: string; ownHooks: string[] }): Decision {
  if (state.ci) return { set: false, why: "CI makes no commits" };
  if (state.current === ".githooks") return { set: false, why: "already set" };
  if (state.current !== "") {
    return { set: false, why: `core.hooksPath is ${state.current}; leaving it alone` };
  }
  if (state.ownHooks.length > 0) {
    return {
      set: false,
      why: `.git/hooks has ${state.ownHooks.join(", ")}, which .githooks would replace. To use both, call .githooks/commit-msg from yours`,
    };
  }
  return { set: true };
}

const git = async (...args: string[]) => {
  const run = Bun.spawn(["git", ...args], { stdout: "pipe", stderr: "ignore" });
  return { ok: (await run.exited) === 0, out: (await new Response(run.stdout).text()).trim() };
};

if (import.meta.main) {
  try {
    const inside = await git("rev-parse", "--git-path", "hooks");
    if (inside.ok) {
      const ownHooks = existsSync(inside.out)
        ? readdirSync(inside.out).filter((name) => !name.endsWith(".sample"))
        : [];
      const decision = decide({
        ci: Boolean(process.env.CI),
        current: (await git("config", "--get", "core.hooksPath")).out,
        ownHooks,
      });
      if (decision.set) {
        await git("config", "core.hooksPath", ".githooks");
        console.log("git hooks: using .githooks (the commit message is checked when you commit)");
      } else if (decision.why !== "already set" && !process.env.CI) {
        console.log(`git hooks: not installed. ${decision.why}.`);
      }
    }
  } catch {
    // Not a git checkout, or no git: nothing to install.
  }
}
