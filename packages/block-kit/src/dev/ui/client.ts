import { ROUTES, type Snapshot } from "../protocol";

/** Whether the page is hearing from the emulator: `lost` while it's stopped or unreachable. */
export type ConnectionStatus = "connecting" | "open" | "lost";

/** How the page talks to the emulator. Injectable, so tests can point it at a server of their own. */
export interface EmulatorClient {
  /** Calls `onSnapshot` with every state, and `onStatus` as the connection drops and returns. */
  subscribe: (
    onSnapshot: (snapshot: Snapshot) => void,
    onStatus: (status: ConnectionStatus) => void,
  ) => () => void;
  /** `fetch` against the emulator, for the page's own POSTs and the interaction transport. */
  fetch: typeof fetch;
}

/**
 * Reads the emulator's event stream, and keeps trying every `retryMs` while it's gone, so a
 * restarted emulator picks the page back up. Built on `fetch` rather than `EventSource`, which
 * gives up for good on some failures.
 */
export function httpClient(
  base = "",
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
  retryMs = 1000,
): EmulatorClient {
  const at = (input: RequestInfo | URL) =>
    typeof input === "string" && input.startsWith("/") ? `${base}${input}` : input;
  return {
    fetch: (input, init) => fetchImpl(at(input), init),
    subscribe(onSnapshot, onStatus) {
      const stop = new AbortController();
      void (async () => {
        let status: ConnectionStatus = "connecting";
        const set = (next: ConnectionStatus) => {
          if (next !== status && !stop.signal.aborted) onStatus((status = next));
        };
        while (!stop.signal.aborted) {
          try {
            const res = await fetchImpl(`${base}${ROUTES.events}`, { signal: stop.signal });
            if (!res.ok || !res.body) throw new Error(`events answered ${res.status}`);
            await readEvents(res.body, (data) => {
              set("open");
              onSnapshot(JSON.parse(data) as Snapshot);
            });
          } catch {
            // Refused, reset or aborted: handled below.
          }
          if (stop.signal.aborted) return;
          set("lost");
          await new Promise((resolve) => setTimeout(resolve, retryMs));
        }
      })();
      return () => stop.abort();
    },
  };
}

/** Calls `onData` with each event's `data:` from a `text/event-stream` body, until it ends. */
async function readEvents(body: ReadableStream<Uint8Array>, onData: (data: string) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    let end: number;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const event = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = event
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n");
      if (data) onData(data);
    }
  }
}
