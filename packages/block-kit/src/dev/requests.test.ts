// @vitest-environment node
import { request as httpRequest } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createEmulator, hostAllowed } from "./emulator";
import { serve } from "./node";
import { ROUTES } from "./protocol";

/**
 * Who may talk to the emulator. It signs whatever reaches it as the app's own requests, so a web
 * page the user happens to have open mustn't be able to reach it: not by rebinding its own name to
 * 127.0.0.1, and not with a cross-site form post or image load.
 */

function emulator(host?: string) {
  return createEmulator({
    host,
    requestUrl: "http://127.0.0.1:1/slack/events",
    signingSecret: "secret",
    publicUrl: "http://localhost:4000",
  });
}

const POST_MESSAGE = "/api/chat.postMessage?token=xoxb-1&channel=C0123456789&text=hello";

describe("the Host check", () => {
  it.each(["localhost", "127.0.0.1", "[::1]"])("answers requests to %s", async (name) => {
    const response = await emulator().fetch(new Request(`http://${name}:4000/`));
    expect(response.status).toBe(200);
  });

  it("refuses a DNS-rebound name, on every route", async () => {
    const dev = emulator();
    const paths = ["/", ROUTES.events, `${ROUTES.assets}index.js`, POST_MESSAGE];
    const statuses = await Promise.all(
      paths.map(async (path) => {
        const response = await dev.fetch(new Request(`http://rebind.example:4000${path}`));
        return response.status;
      }),
    );
    expect(statuses).toEqual(paths.map(() => 403));
    expect(dev.snapshot().messages).toEqual([]);
  });

  it("accepts the --host it listens on, and any name on a wildcard address", () => {
    expect(hostAllowed("192.168.1.20", "192.168.1.20")).toBe(true);
    expect(hostAllowed("rebind.example", "192.168.1.20")).toBe(false);
    expect(hostAllowed("[fe80::1]", "FE80:0::1")).toBe(true);
    expect(hostAllowed("localhost", "::1")).toBe(true);
    expect(hostAllowed("dev.example", "0.0.0.0")).toBe(true);
    expect(hostAllowed("dev.example", "::")).toBe(true);
  });

  const stops: (() => Promise<void>)[] = [];
  afterEach(async () => {
    while (stops.length) await stops.pop()!();
  });

  it("reads the Host header of a real request", async () => {
    const server = await serve(emulator().fetch, { port: 0, host: "127.0.0.1" });
    stops.push(server.close);
    const status = (host: string) =>
      new Promise<number | undefined>((resolve, reject) => {
        const req = httpRequest(
          { host: "127.0.0.1", port: server.port, path: "/", headers: { host } },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          },
        );
        req.on("error", reject);
        req.end();
      });
    expect(await status(`localhost:${server.port}`)).toBe(200);
    expect(await status(`rebind.example:${server.port}`)).toBe(403);
  });
});

describe("requests from other sites", () => {
  it.each([
    ["Sec-Fetch-Site: cross-site", { "sec-fetch-site": "cross-site" }],
    ["another Origin", { origin: "https://site.example" }],
  ])("can't call the Web API with %s", async (_, headers) => {
    const dev = emulator();
    const response = await dev.fetch(
      new Request(`http://localhost:4000${POST_MESSAGE}`, { headers }),
    );
    expect(response.status).toBe(403);
    expect(dev.snapshot().messages).toEqual([]);
  });

  it("can't post to a response_url", async () => {
    const response = await emulator().fetch(
      new Request(`http://localhost:4000${ROUTES.responseUrl}T0123456789/1/abc`, {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site", "content-type": "application/json" },
        body: JSON.stringify({ text: "hello" }),
      }),
    );
    expect(response.status).toBe(403);
  });

  it("leaves the app's own calls alone: they send neither header", async () => {
    const dev = emulator();
    const response = await dev.fetch(new Request(`http://localhost:4000${POST_MESSAGE}`));
    expect(await response.json()).toMatchObject({ ok: true, channel: "C0123456789" });
    expect(dev.snapshot().messages).toHaveLength(1);
    const hook = await dev.fetch(
      new Request(`http://localhost:4000${ROUTES.responseUrl}unknown`, {
        method: "POST",
        body: "{}",
      }),
    );
    expect(hook.status).toBe(404);
  });
});
