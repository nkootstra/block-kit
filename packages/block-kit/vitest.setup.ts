import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Testing Library unmounts what a test rendered by itself only when the runner has global
// `afterEach`, and vitest here runs without globals. Without this, a test that renders after
// another can find that one's leftover DOM ("Found multiple elements"), depending on the order.
afterEach(cleanup);
