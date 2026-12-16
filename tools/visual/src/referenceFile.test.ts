import { afterEach, describe, expect, it } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  compressReference,
  decompressReference,
  listReferenceNames,
  readReference,
  referenceExists,
  referencePath,
  writeReference,
} from "./referenceFile";

const html = '<p style="color: red">café 😀</p>'.repeat(50);
const dirs: string[] = [];
const tempDir = async () => {
  const dir = await mkdtemp(join(tmpdir(), "reference-file-"));
  dirs.push(dir);
  return dir;
};
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("compressReference", () => {
  it("round-trips the exact text, non-ASCII included", () => {
    expect(decompressReference(compressReference(html))).toBe(html);
  });

  it("is smaller than the text and byte-for-byte the same on every call", () => {
    const first = compressReference(html);
    expect(first.length).toBeLessThan(Buffer.byteLength(html) / 5);
    expect(Buffer.from(compressReference(html)).equals(Buffer.from(first))).toBe(true);
  });
});

describe("referencePath", () => {
  it("names the compressed file next to the fixture", () => {
    expect(referencePath("/f", "catalog/actions/button@open+dark")).toBe(
      "/f/catalog/actions/button@open+dark.reference.html.br",
    );
  });
});

describe("writeReference / readReference / listReferenceNames", () => {
  it("writes into missing folders and reads the same text back", async () => {
    const dir = await tempDir();
    await writeReference(dir, "a/b/c", html);
    expect(await readReference(dir, "a/b/c")).toBe(html);
  });

  it("lists names of compressed references only, sorted", async () => {
    const dir = await tempDir();
    await writeReference(dir, "z/last", "<p>z</p>");
    await writeReference(dir, "a/first@open", "<p>a</p>");
    await mkdir(join(dir, "a"), { recursive: true });
    await writeFile(join(dir, "a", "old.reference.html"), "<p>uncompressed</p>");
    await writeFile(join(dir, "a", "first.json"), "{}");
    expect(await listReferenceNames(dir)).toEqual(["a/first@open", "z/last"]);
  });
});

describe("referenceExists", () => {
  it("is true for a written reference and false for another name", async () => {
    const dir = await tempDir();
    await writeReference(dir, "a/here", html);
    expect(await referenceExists(dir, "a/here")).toBe(true);
    expect(await referenceExists(dir, "a/elsewhere")).toBe(false);
  });

  it("does not count an uncompressed .reference.html", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, "a"), { recursive: true });
    await writeFile(join(dir, "a", "old.reference.html"), "<p>x</p>");
    expect(await referenceExists(dir, "a/old")).toBe(false);
  });
});

describe("readReference failures", () => {
  it("rejects for a reference that is not stored", async () => {
    const dir = await tempDir();
    await expect(readReference(dir, "missing/one")).rejects.toThrow();
  });

  it("rejects for a file that is not a brotli stream", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, "a"), { recursive: true });
    await writeFile(join(dir, "a", "bad.reference.html.br"), "<p>plain text, not brotli</p>");
    await expect(readReference(dir, "a/bad")).rejects.toThrow();
  });

  it("rejects for a truncated brotli stream", () => {
    const stored = compressReference(html);
    expect(() => decompressReference(stored.slice(0, stored.length - 5))).toThrow();
  });
});
