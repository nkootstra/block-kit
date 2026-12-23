import { afterEach, describe, expect, it } from "bun:test";
import { fetchImage } from "./remoteImages";

let server: ReturnType<typeof Bun.serve> | undefined;
afterEach(() => server?.stop(true));

/** A server that gives these answers one after another, and what fetchImage makes of it. */
async function load(...answers: (() => Response | Promise<Response>)[]) {
  let asked = 0;
  server = Bun.serve({ port: 0, fetch: () => answers[asked++]!() });
  const url = `http://localhost:${server.port}/icon.png`;
  const log: string[] = [];
  const image = await fetchImage(url, { timeout: 200, pause: 1, log: (line) => log.push(line) });
  return {
    asked,
    image: image && { type: image.type, text: Buffer.from(image.body).toString() },
    log: log.map((line) => line.replace(url, "<url>")),
  };
}

const works = () => new Response("bytes", { headers: { "content-type": "image/png" } });
const unavailable = () => new Response("busy", { status: 503 });
const stalls = () => new Promise<Response>(() => {});
const image = { type: "image/png", text: "bytes" };

describe("fetchImage", () => {
  it("returns the bytes as served, without a word when it works at once", async () => {
    expect(await load(works)).toEqual({ asked: 1, image, log: [] });
  });

  it("tries again when the server fails, and says so", async () => {
    expect(await load(unavailable, works)).toEqual({
      asked: 2,
      image,
      log: ["image <url>: HTTP 503, trying again (2 of 3)"],
    });
  });

  it("tries again when there is no answer in time", async () => {
    expect(await load(stalls, works)).toEqual({
      asked: 2,
      image,
      log: ["image <url>: no answer in 0.2 seconds, trying again (2 of 3)"],
    });
  });

  it("gives up after three tries", async () => {
    expect(await load(unavailable, unavailable, unavailable, works)).toEqual({
      asked: 3,
      image: undefined,
      log: [
        "image <url>: HTTP 503, trying again (2 of 3)",
        "image <url>: HTTP 503, trying again (3 of 3)",
        "image <url>: HTTP 503, giving up",
      ],
    });
  });

  it("doesn't ask again for an image that isn't there", async () => {
    const gone = () => new Response("", { status: 404 });
    expect(await load(gone, works)).toEqual({
      asked: 1,
      image: undefined,
      log: ["image <url>: HTTP 404, giving up"],
    });
  });
});
