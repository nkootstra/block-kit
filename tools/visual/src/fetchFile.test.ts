import { afterEach, describe, expect, it } from "bun:test";
import { fetchFile } from "./fetchFile";

let server: ReturnType<typeof Bun.serve> | undefined;
afterEach(() => server?.stop(true));

/** A server that gives these answers one after another, and what fetchFile makes of it. */
async function load(...answers: (() => Response | Promise<Response>)[]) {
  let asked = 0;
  server = Bun.serve({ port: 0, fetch: () => answers[asked++]!() });
  const url = `http://localhost:${server.port}/icon.png`;
  const log: string[] = [];
  const file = await fetchFile("image", url, {
    timeout: 200,
    pause: 1,
    log: (line) => log.push(line),
    problemWith: (body) => (body.length < 5 ? "cut short" : undefined),
  });
  return {
    asked,
    file: "problem" in file ? file : { type: file.type, text: Buffer.from(file.body).toString() },
    log: log.map((line) => line.replace(url, "<url>")),
  };
}

const works = () => new Response("bytes", { headers: { "content-type": "image/png" } });
const unavailable = () => new Response("busy", { status: 503 });
const stalls = () => new Promise<Response>(() => {});
const file = { type: "image/png", text: "bytes" };

describe("fetchFile", () => {
  it("returns the bytes as served, without a word when it works at once", async () => {
    expect(await load(works)).toEqual({ asked: 1, file, log: [] });
  });

  it("tries again when the server fails, and says so", async () => {
    expect(await load(unavailable, works)).toEqual({
      asked: 2,
      file,
      log: ["image <url>: HTTP 503, trying again (2 of 3)"],
    });
  });

  it("tries again when there is no answer in time", async () => {
    expect(await load(stalls, works)).toEqual({
      asked: 2,
      file,
      log: ["image <url>: no answer in 0.2 seconds, trying again (2 of 3)"],
    });
  });

  it("tries again when the file that arrives is no good", async () => {
    expect(await load(() => new Response("byt"), works)).toEqual({
      asked: 2,
      file,
      log: ["image <url>: cut short, trying again (2 of 3)"],
    });
  });

  it("gives up after three tries", async () => {
    expect(await load(unavailable, unavailable, unavailable, works)).toEqual({
      asked: 3,
      file: { problem: "HTTP 503" },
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
      file: { problem: "HTTP 404" },
      log: ["image <url>: HTTP 404, giving up"],
    });
  });
});
