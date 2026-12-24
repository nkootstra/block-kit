import { useEffect, useMemo, useState } from "react";
import type { WebApiClient } from "./client";
import {
  createWebApiResolvers,
  type WebApiResolvers,
  type WebApiResolversOptions,
} from "./resolvers";

/**
 * `createWebApiResolvers`, wired up to re-render the calling component whenever a lookup
 * completes. Pass the returned resolvers straight to `<BlockKitProvider resolvers={...}>`.
 *
 * `opts` is only read when `client` (identity) changes, matching `createWebApiResolvers` being
 * called once per client rather than on every render.
 */
export function useWebApiResolvers(
  client: WebApiClient,
  opts?: WebApiResolversOptions,
): WebApiResolvers {
  // `opts` is a snapshot taken at creation time, like `client`: intentionally excluded below.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const resolvers = useMemo(() => createWebApiResolvers(client, opts), [client]);
  const [lookups, setLookups] = useState(0);

  useEffect(() => resolvers.subscribe(() => setLookups((n) => n + 1)), [resolvers]);

  // A new object after each lookup, so the provider's context changes with it: a modal's body and
  // anything else memoized under the provider re-renders only then.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => ({ ...resolvers }), [resolvers, lookups]);
}
