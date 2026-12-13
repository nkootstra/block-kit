import { describe, expect, it } from "bun:test";
import { INTERACTIONS } from "./interactions";
import { readLock, readPayloads } from "./lock";
import { parseReferenceName } from "./names";
import { parseTarget } from "./targets";

describe("INTERACTIONS", () => {
  it("names fixtures with a reference of the interaction, and controls by valid addresses", async () => {
    const payloads = await readPayloads();
    const references = Object.keys(await readLock());
    for (const [key, steps] of Object.entries(INTERACTIONS)) {
      const { fixture, interaction } = parseReferenceName(key);
      expect([key, payloads.has(fixture)]).toEqual([key, true]);
      const captured = references.some((name) => {
        const ref = parseReferenceName(name);
        return ref.fixture === fixture && ref.interaction === interaction;
      });
      expect([key, captured]).toEqual([key, true]);
      for (const step of steps) {
        const spec = "click" in step ? step.click : "hover" in step ? step.hover : undefined;
        if (typeof spec === "string")
          expect([key, spec, !!parseTarget(spec)]).toEqual([key, spec, true]);
      }
    }
  });
});
