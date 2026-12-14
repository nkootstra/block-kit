/**
 * A full `bun run capture` takes every fixture's references in one run that lasts hours: a
 * fixture's `@open` and `@pick` came out up to 14 hours apart (catalog/input/multi-users-select,
 * December 2026). A reference recaptured weeks later is from another run. A day tells them apart.
 */
const RUN = 24 * 60 * 60 * 1000;

/** Whether two references' `capturedAt` (snapshot.js) put them in the same capture run. */
export function sameCaptureRun(a: string | undefined, b: string | undefined): boolean {
  // A missing or unreadable time parses to NaN, which is never within the run.
  const gap = Math.abs(Date.parse(a ?? "") - Date.parse(b ?? ""));
  return gap <= RUN;
}
