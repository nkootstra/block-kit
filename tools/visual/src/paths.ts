/** Where the harness finds the rest of the repository. */
import { join, resolve } from "node:path";

/** The repository root. */
export const ROOT = resolve(import.meta.dir, "../../..");
/** The fixture payloads with their references, recordings and baselines. */
export const FIXTURES = join(ROOT, "fixtures");
/** The package the harness renders. */
export const PACKAGE = join(ROOT, "packages/block-kit");
