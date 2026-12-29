// Adds the response headers Blume's generated `dist/_headers` lacks. Workers Static Assets reads that
// file; shipping a `public/_headers` instead would make Blume skip its own, so this appends to it
// after the build:
// - The build's `/_astro/*` files have content hashes in their names, so they can be cached for a
//   year without revalidation. Blume leaves them at `max-age=0, must-revalidate`.
// - `/llms-full.txt` copies the whole site for agents; `noindex` keeps it out of search results,
//   where the pages themselves belong. Agents can still fetch it.
// - `/slack-changes/rss.xml`, which slack-changes-feed.ts writes as a static file, is served as
//   `application/rss+xml`; without the rule it would go out with the assets' default XML type.
// - Keep the docs policy report-only. The hashes cover Blume and Astro inline scripts in the
//   built HTML. Review them after upgrades. Inline styles include server-rendered previews.
// It fails the build when `_headers` is missing, so a Blume change that stops writing it is noticed.
import { appendFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const file = join(resolve(import.meta.dir, ".."), "dist", "_headers");

const rules = `
/_astro/*
  Cache-Control: public, max-age=31536000, immutable
/llms-full.txt
  X-Robots-Tag: noindex
/slack-changes/rss.xml
  Content-Type: application/rss+xml; charset=utf-8
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: accelerometer=(), autoplay=(), camera=(), display-capture=(), encrypted-media=(), geolocation=(), gyroscope=(), hid=(), magnetometer=(), microphone=(), midi=(), payment=(), publickey-credentials-get=(), screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()
  X-Frame-Options: DENY
  Content-Security-Policy-Report-Only: default-src 'self'; script-src 'self' 'sha256-0O7iB6zr9x0r6X6eWYITC9V5q+yWCGAoFvcysBGbY9Q=' 'sha256-ItKdrpwrAgbUZiCbZFuIy05RtmsQ08hLE5fp3LatS9M=' 'sha256-aqX9ajRblosb1KxchU1USfi5a5SmDsUFFmOO3m22Dyw=' 'sha256-p/0bJ2q1tqFaQIrAWUNm0FwHlq4ZrT6RWtZvQrsMTnw=' 'sha256-uOvjJaOy+6RQtIXfVQ7Nk2/CILotc9tiBDu7Bf3RNro=' 'sha256-vSKND6nQi+q6zGj2tcFfuAym5v1VnZkwgH+LITYO9VI=' 'sha256-xKBggZ2csD5Lp4tQr9izOLUTCZc1Nf4gged/rUHQ2+Y='; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.block-kit.dev https://cdn.jsdelivr.net; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
`;

const current = await readFile(file, "utf8").catch(() => {
  throw new Error(`${file} is missing; does Blume still write _headers?`);
});
if (!current.includes("/_astro/*\n  Cache-Control")) await appendFile(file, rules);
