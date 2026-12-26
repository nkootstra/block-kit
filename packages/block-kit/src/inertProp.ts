import { type HTMLAttributes, version } from "react";

/**
 * `inert` as the installed React takes it: a boolean from 19, which treats an empty string as off,
 * and the empty string before it, which warns about a boolean on an attribute it doesn't know.
 */
const INERT = Number.parseInt(version, 10) >= 19 ? true : "";

/** The props that make an element `inert`, or none. */
export const inertProp = (on: boolean) =>
  (on ? { inert: INERT } : {}) as HTMLAttributes<HTMLElement>;
