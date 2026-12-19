import { describe, expect, it } from "bun:test";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

/** The files Turbo hashes for a task, relative to its package: what `--affected` reads too. */
async function inputsOf(task: string): Promise<string[]> {
  const [pkg] = task.split("#");
  const run = Bun.spawn(["bunx", "turbo", "run", "test", `--filter=${pkg}`, "--dry=json"], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  });
  const dry = JSON.parse(await new Response(run.stdout).text()) as {
    tasks: { taskId: string; inputs: Record<string, string> }[];
  };
  return Object.keys(dry.tasks.find((t) => t.taskId === task)!.inputs);
}

describe("turbo inputs", () => {
  // CI runs `turbo run test --affected` on a pull request. The root fixtures/ directory belongs to
  // no workspace, so a pull request that only recaptures references skipped the tools/visual tests
  // that read them, and main went red once it merged.
  it("counts the committed references as inputs of the tools/visual tests", async () => {
    const inputs = await inputsOf("@block-kit/visual#test");
    expect(inputs).toContain("../../fixtures/references.lock.json");
    expect(inputs).toContain("../../fixtures/catalog/actions/all-selects.reference.html.br");
  });
});
