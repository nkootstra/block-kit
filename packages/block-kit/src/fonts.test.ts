import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const fonts = join(root, "fonts");
const css = readFileSync(join(fonts, "fonts.css"), "utf8");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  exports: Record<string, string>;
};

interface Face {
  family?: string;
  weight?: string;
  style?: string;
  file?: string;
  range: Set<number>;
}

/** The code points a `unicode-range` covers. */
function expand(range: string): Set<number> {
  const points = new Set<number>();
  for (const part of range.split(",")) {
    const [from = "", to = from] = part.trim().replace(/^U\+/i, "").split("-");
    for (let c = Number.parseInt(from, 16); c <= Number.parseInt(to, 16); c++) points.add(c);
  }
  return points;
}

const faces: Face[] = [...css.matchAll(/@font-face \{([^}]*)\}/g)].map(([, body = ""]) => ({
  family: /font-family: "([^"]+)"/.exec(body)?.[1],
  weight: /font-weight: (\d+)/.exec(body)?.[1],
  style: /font-style: (\w+)/.exec(body)?.[1],
  file: /url\("\.\/([^"]+)"\)/.exec(body)?.[1],
  range: expand(/unicode-range:\s*([^;]+);/.exec(body)?.[1] ?? ""),
}));

/** The strings of a WOFF2 file's name table, by name ID (the first record of each). */
function nameRecords(file: string): Map<number, string> {
  const woff = readFileSync(file);
  const tables = woff.readUInt16BE(12);
  const compressed = woff.readUInt32BE(20);
  let at = 48;
  const base128 = () => {
    let value = 0;
    for (;;) {
      const byte = woff[at++]!;
      value = value * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) return value;
    }
  };
  // The table directory lists each table's length in the decompressed stream; `name` is tag 5.
  const lengths: { tag: number; length: number }[] = [];
  for (let i = 0; i < tables; i++) {
    const flags = woff[at++]!;
    const tag = flags & 0x3f;
    if (tag === 0x3f) at += 4;
    const original = base128();
    // glyf (10) and loca (11) are transformed unless their version bits say not; the others never.
    const transformed = tag === 10 || tag === 11 ? flags >> 6 !== 3 : flags >> 6 !== 0;
    lengths.push({ tag, length: transformed ? base128() : original });
  }
  const data = brotliDecompressSync(woff.subarray(at, at + compressed));
  let start = 0;
  for (const { tag, length } of lengths) {
    if (tag === 5) {
      const table = data.subarray(start, start + length);
      const count = table.readUInt16BE(2);
      const strings = table.readUInt16BE(4);
      const found = new Map<number, string>();
      for (let i = 0; i < count; i++) {
        const [platform, , , id, size, offset] = [0, 2, 4, 6, 8, 10].map((o) =>
          table.readUInt16BE(6 + i * 12 + o),
        );
        const raw = table.subarray(strings + offset!, strings + offset! + size!);
        if (!found.has(id!)) {
          found.set(
            id!,
            platform === 3 ? raw.swap16().toString("utf16le") : raw.toString("latin1"),
          );
        }
      }
      return found;
    }
    start += length;
  }
  throw new Error(`${file} has no name table`);
}

const each = (part: string) =>
  [
    ["Slack-Lato", "400", "normal", part],
    ["Slack-Lato", "700", "normal", part],
    ["Slack-Lato", "900", "normal", part],
    ["Slack-Lato", "400", "italic", part],
    ["Slack-Lato", "700", "italic", part],
  ] as const;

describe("fonts.css", () => {
  it("declares Slack-Lato's five styles, each in a Latin and a Latin Extended file", () => {
    const styles = faces.map(({ family, weight, style, file }) => [
      family,
      weight,
      style,
      file?.replace(/^block-kit-text-(latin(?:-ext)?)-.*$/, "$1"),
    ]);
    expect(styles).toEqual([...each("latin"), ...each("latin-ext")]);
  });

  it("points at font files that exist", () => {
    const missing = faces.filter(({ file }) => !file || !existsSync(join(fonts, file)));
    expect(missing).toEqual([]);
    expect(readdirSync(fonts).filter((f) => f.endsWith(".woff2"))).toHaveLength(10);
  });

  it("limits each face to its own characters, so a page fetches only the files it draws with", () => {
    const latin = faces.filter(({ file }) => file?.includes("-latin-"));
    const ext = faces.filter(({ file }) => file?.includes("-latin-ext-"));
    expect(faces.filter((face) => face.range.size === 0)).toEqual([]);
    expect(latin[0]!.range.has("a".codePointAt(0)!)).toBe(true);
    expect(latin[0]!.range.has(0x142)).toBe(false);
    // ł (Polish), ğ (Turkish), č (Czech) and ẵ (Vietnamese) are what @fontsource/lato's latin-ext
    // face covered.
    expect([0x142, 0x11f, 0x10d, 0x1ef3].filter((letter) => !ext[0]!.range.has(letter))).toEqual(
      [],
    );
    expect([...latin[0]!.range].filter((c) => ext[0]!.range.has(c))).toEqual([]);
  });
});

describe("the font files", () => {
  const files = readdirSync(fonts).filter((f) => f.endsWith(".woff2"));

  it("carry a name that isn't the reserved name Lato (SIL OFL 1.1, section 3)", () => {
    const named = files.map((file) => {
      const names = nameRecords(join(fonts, file));
      return {
        file,
        family: names.get(1),
        reserved: [1, 4, 6, 16].filter((id) => /lato/i.test(names.get(id) ?? "")),
      };
    });
    expect(named.filter(({ reserved }) => reserved.length > 0)).toEqual([]);
    expect(named.filter(({ family }) => family !== "Block Kit Text")).toEqual([]);
  });
});

describe("the package", () => {
  it("exports fonts.css", () => {
    expect(pkg.exports["./fonts.css"]).toBe("./fonts/fonts.css");
  });

  // `npm pack` takes seconds when the other packages' tests run beside it.
  it("packs the stylesheet, every font file it names and the license", () => {
    const [{ files = [] } = {}] = JSON.parse(
      execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
        cwd: root,
        encoding: "utf8",
      }),
    ) as { files?: { path: string }[] }[];
    const packed = files.map(({ path }) => path);
    expect(packed).toContain("fonts/fonts.css");
    expect(packed).toContain("fonts/OFL.txt");
    expect(packed.filter((path) => path.endsWith(".woff2")).toSorted()).toEqual(
      faces.map(({ file }) => `fonts/${file}`).toSorted(),
    );
  }, 60_000);

  it("is the family the stylesheet asks for first", () => {
    expect(readFileSync(join(root, "src/base.css"), "utf8")).toMatch(/--sbk-font: "Slack-Lato"/);
  });
});
