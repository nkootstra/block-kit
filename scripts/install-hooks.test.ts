import { describe, expect, it } from "bun:test";
import { decide } from "./install-hooks";

describe("decide", () => {
  const clean = { ci: false, current: "", ownHooks: [] };

  it("sets the hooks path in a checkout with no hooks of its own", () => {
    expect(decide(clean)).toEqual({ set: true });
  });

  it("does nothing in CI or when it's already set", () => {
    expect(decide({ ...clean, ci: true }).set).toBe(false);
    expect(decide({ ...clean, current: ".githooks" }).set).toBe(false);
  });

  it("leaves another hooks path, and hooks in .git/hooks, alone", () => {
    expect(decide({ ...clean, current: ".husky" })).toMatchObject({ set: false });
    expect(decide({ ...clean, ownHooks: ["pre-commit"] })).toMatchObject({ set: false });
  });
});
