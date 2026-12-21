// Extracts one file from a zip archive with node's zlib. The Playwright image has node but no
// unzip, and since v1.66 no python3 either.
// Usage: node unzip.mjs <archive.zip> <entry name> <output path>
import { readFileSync, writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

const [archive, name, output] = process.argv.slice(2);
const zip = readFileSync(archive);

// The end of central directory record sits in the last 64 KiB plus its 22 fixed bytes.
const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
if (end < 0) throw new Error(`${archive} has no end of central directory record`);
const entries = zip.readUInt16LE(end + 10);
let at = zip.readUInt32LE(end + 16);

for (let i = 0; i < entries; i++) {
  if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error(`${archive}: bad central directory`);
  const method = zip.readUInt16LE(at + 10);
  const compressedSize = zip.readUInt32LE(at + 20);
  const nameLength = zip.readUInt16LE(at + 28);
  const extraLength = zip.readUInt16LE(at + 30);
  const commentLength = zip.readUInt16LE(at + 32);
  const local = zip.readUInt32LE(at + 42);
  const entry = zip.toString("utf8", at + 46, at + 46 + nameLength);
  at += 46 + nameLength + extraLength + commentLength;
  if (entry !== name) continue;

  // The local header repeats the name and has its own extra field before the data starts.
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const data = zip.subarray(start, start + compressedSize);
  if (method === 0) writeFileSync(output, data);
  else if (method === 8) writeFileSync(output, inflateRawSync(data));
  else throw new Error(`${name} uses compression method ${method}`);
  process.exit(0);
}
throw new Error(`${archive} has no ${name}`);
