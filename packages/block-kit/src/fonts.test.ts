import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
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

/** WOFF2's known table tags, by the index its table directory stores instead of the tag. */
const KNOWN_TAGS = [
  "cmap",
  "head",
  "hhea",
  "hmtx",
  "maxp",
  "name",
  "OS/2",
  "post",
  "cvt ",
  "fpgm",
  "glyf",
  "loca",
  "prep",
  "CFF ",
  "VORG",
  "EBDT",
  "EBLC",
  "gasp",
  "hdmx",
  "kern",
  "LTSH",
  "PCLT",
  "VDMX",
  "vhea",
  "vmtx",
  "BASE",
  "GDEF",
  "GPOS",
  "GSUB",
  "EBSC",
  "JSTF",
  "MATH",
  "CBDT",
  "CBLC",
  "COLR",
  "CPAL",
  "SVG ",
  "sbix",
  "acnt",
  "avar",
  "bdat",
  "bloc",
  "bsln",
  "cvar",
  "fdsc",
  "feat",
  "fmtx",
  "fvar",
  "gvar",
  "hsty",
  "just",
  "lcar",
  "mort",
  "morx",
  "opbd",
  "prop",
  "trak",
  "Zapf",
  "Silf",
  "Glat",
  "Gloc",
  "Feat",
  "Sill",
];

/**
 * A WOFF2 file's tables, decompressed, by tag. A glyf or loca table in its WOFF2 transform is keyed
 * "glyf transformed" or "loca transformed".
 */
function tables(file: string | Buffer): Map<string, Buffer> {
  const woff = typeof file === "string" ? readFileSync(file) : file;
  const count = woff.readUInt16BE(12);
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
  // The table directory lists each table's length in the decompressed stream, in stream order.
  const entries: { tag: string; length: number }[] = [];
  for (let i = 0; i < count; i++) {
    const flags = woff[at++]!;
    const index = flags & 0x3f;
    let tag = KNOWN_TAGS[index] ?? "";
    if (index === 0x3f) {
      tag = woff.toString("latin1", at, at + 4);
      at += 4;
    }
    const original = base128();
    // glyf (10) and loca (11) are transformed unless their version bits say not; the others never.
    const transformed = index === 10 || index === 11 ? flags >> 6 !== 3 : flags >> 6 !== 0;
    const key = transformed && (index === 10 || index === 11) ? `${tag} transformed` : tag;
    entries.push({ tag: key, length: transformed ? base128() : original });
  }
  const data = brotliDecompressSync(woff.subarray(at, at + compressed));
  const found = new Map<string, Buffer>();
  let start = 0;
  for (const { tag, length } of entries) {
    found.set(tag, data.subarray(start, start + length));
    start += length;
  }
  return found;
}

/** The strings of a WOFF2 file's name table, by name ID (the first record of each). */
function nameRecords(file: string): Map<number, string> {
  const table = tables(file).get("name");
  if (!table) throw new Error(`${file} has no name table`);
  const count = table.readUInt16BE(2);
  const strings = table.readUInt16BE(4);
  const found = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const [platform, , , id, size, offset] = [0, 2, 4, 6, 8, 10].map((o) =>
      table.readUInt16BE(6 + i * 12 + o),
    );
    const raw = table.subarray(strings + offset!, strings + offset! + size!);
    if (!found.has(id!)) {
      found.set(id!, platform === 3 ? raw.swap16().toString("utf16le") : raw.toString("latin1"));
    }
  }
  return found;
}

/** The code points a WOFF2 file has glyphs for, from its cmap's format 4 subtables. */
function characters(file: string): Set<number> {
  const cmap = tables(file).get("cmap")!;
  const found = new Set<number>();
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const at = cmap.readUInt32BE(4 + i * 8 + 4);
    if (cmap.readUInt16BE(at) !== 4) continue;
    const size = cmap.readUInt16BE(at + 6);
    for (let segment = 0; segment < size; segment += 2) {
      const end = cmap.readUInt16BE(at + 14 + segment);
      const start = cmap.readUInt16BE(at + 16 + size + segment);
      for (let c = start; c <= end && c !== 0xffff; c++) found.add(c);
    }
  }
  return found;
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
  it("declares Slack-Lato's five styles, each in the same files", () => {
    const styles = faces.map(({ family, weight, style, file }) => [
      family,
      weight,
      style,
      file?.replace(/^block-kit-text-((?:latin|symbols)(?:-ext)?|cyrillic|greek)-.*$/, "$1"),
    ]);
    expect(styles).toEqual([
      ...each("latin"),
      ...each("latin-ext"),
      ...each("symbols"),
      ...each("symbols-ext"),
      ...each("cyrillic"),
      ...each("greek"),
    ]);
  });

  it("points at font files that exist", () => {
    const missing = faces.filter(({ file }) => !file || !existsSync(join(fonts, file)));
    expect(missing).toEqual([]);
    expect(readdirSync(fonts).filter((f) => f.endsWith(".woff2"))).toHaveLength(30);
  });

  it("limits each face to its own characters, so a page fetches only the files it draws with", () => {
    const latin = faces.filter(({ file }) => file?.includes("-latin-"));
    const ext = faces.filter(({ file }) => file?.includes("-latin-ext-"));
    expect(faces.filter((face) => face.range.size === 0)).toEqual([]);
    expect(latin[0]!.range.has("a".codePointAt(0)!)).toBe(true);
    expect(latin[0]!.range.has(0x142)).toBe(false);
    // ł (Polish), ğ (Turkish), č (Czech) and ẃ (Welsh) are what @fontsource/lato 5's latin-ext face
    // covered.
    expect([0x142, 0x11f, 0x10d, 0x1e83].filter((letter) => !ext[0]!.range.has(letter))).toEqual(
      [],
    );
    expect([...latin[0]!.range].filter((c) => ext[0]!.range.has(c))).toEqual([]);
  });

  it("lists each character in one face of a style only", () => {
    const twice = faces.flatMap((face, i) =>
      faces
        .slice(i + 1)
        .filter(({ weight, style }) => weight === face.weight && style === face.style)
        .flatMap(({ file, range }) =>
          [...range].filter((c) => face.range.has(c)).map((c) => `${file} U+${c.toString(16)}`),
        ),
    );
    expect(twice).toEqual([]);
  });

  // A page would download the file for a character it doesn't have, or never draw one it has. The X
  // and the o are only in the files for macOS, which draws the other glyphs differently from Slack's
  // file without them (fonts/README.md).
  it("lists exactly the characters the files past Latin have, but for the X and the o", () => {
    const others = faces.filter(({ file }) => !file?.includes("-latin-"));
    expect(others).toHaveLength(20);
    for (const { file, range } of others) {
      const extra = [..."Xo"].map((c) => c.codePointAt(0)!);
      expect([...characters(join(fonts, file!))].toSorted((a, b) => a - b)).toEqual([
        ...extra,
        ...range,
      ]);
    }
  });

  it.each([
    ["symbols", "←→↔↕≤≥≠≈∞√∑●○□─│☀"],
    ["symbols-ext", "⁰⁵₂⅓⅔№℠฿①❶"],
    // Every letter of Vietnamese, in the file of the plain ones, or the pairs wouldn't be kerned.
    [
      "latin",
      "aàáảãạăằắẳẵặâầấẩẫậbcdđeèéẻẽẹêềếểễệghiìíỉĩịklmnoòóỏõọôồốổỗộơờớởỡợpqrstuùúủũụưừứửữựvxyỳýỷỹỵĂÂĐÊÔƠƯ₫",
    ],
    // Romanian, with the comma of today's letters and the cedilla of older text.
    ["latin", "ăâîșțşţĂÂÎȘȚŞŢ"],
    // Russian, then the letters Ukrainian, Belarusian, Serbian, Macedonian and Kazakh add.
    ["cyrillic", "абвгдеёжзийклмнопрстуфхцчшщъыьэюяґєіїўђјљњћџѓѕќәғқңөұүһ"],
    ["greek", "αβγδεζηθικλμνξοπρσςτυφχψωάέήίόύώϊϋΐΰΆΈΉΊΌΎΏ"],
  ])("draws what people type from the %s files", (part, typed) => {
    const face = faces.find(({ file }) => file === `block-kit-text-${part}-regular.woff2`);
    expect([...typed].filter((c) => !face?.range.has(c.codePointAt(0)!))).toEqual([]);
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

  // Chromium draws a file without them differently from Slack's: on Linux its text measures wider
  // (the hinted advances round differently), on macOS its glyphs land on other subpixels.
  it("keep the TrueType hinting and the glyph names of Slack's files", () => {
    const kept = files.map((file) => {
      const found = tables(join(fonts, file));
      return {
        file,
        hinting: ["fpgm", "prep", "cvt "].filter((tag) => found.has(tag)),
        post: found.get("post")?.readUInt32BE(0).toString(16),
      };
    });
    expect(kept.filter(({ hinting, post }) => hinting.length !== 3 || post !== "20000")).toEqual(
      [],
    );
  });

  // Hinting tables with every glyph's program emptied would pass the test above and draw unhinted.
  it("keep each glyph's hinting instructions, not only the hinting tables", () => {
    const empty = files.filter((file) => {
      const glyf = tables(join(fonts, file)).get("glyf transformed");
      // The transformed glyf header: four uint16s, then seven uint32 stream sizes, the last of
      // them the instruction stream's.
      return !glyf || glyf.readUInt32BE(8 + 6 * 4) === 0;
    });
    expect(empty).toEqual([]);
  });
});

describe("the icon fonts", () => {
  const source = readFileSync(join(root, "src/elements/IconFonts.css"), "utf8");
  const fonts = [
    ...source.matchAll(/font-family: "([^"]+)";\s*src: url\("[^,]*base64,([\w+/=]+)"/g),
  ];

  // On Linux with hinting on, FreeType reshapes a TrueType font whose prep program is 7 bytes or
  // shorter, which moves an icon's lines off Slack's. Only CI's report-only comparison draws
  // with hinting on, so nothing else fails if the program goes.
  it("have a program long enough that FreeType leaves their outlines alone", () => {
    const programs = fonts.map(([, family, data]) => [
      family,
      (tables(Buffer.from(data!, "base64")).get("prep")?.length ?? 0) > 7,
    ]);
    expect(programs).toEqual([
      ["sbk-calendar", true],
      ["sbk-clock", true],
      ["sbk-envelope", true],
      ["sbk-link", true],
      ["sbk-search", true],
    ]);
  });

  // The script needs Python packages, so nothing runs it again. If this fails, run the command at
  // its top.
  it("were written by build/icon-fonts.py as it is now", () => {
    const script = readFileSync(join(root, "build/icon-fonts.py"));
    const version = createHash("sha256").update(script).digest("hex").slice(0, 12);
    expect(source).toContain(`build/icon-fonts.py (${version})`);
  });
});

describe("the package", () => {
  it("exports fonts.css", () => {
    expect(pkg.exports["./fonts.css"]).toBe("./fonts/fonts.css");
  });

  // `npm pack` takes seconds when the other packages' tests run beside it.
  it("packs the stylesheet, every font file it names and the licenses", () => {
    const [{ files = [] } = {}] = JSON.parse(
      execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
        cwd: root,
        encoding: "utf8",
      }),
    ) as { files?: { path: string }[] }[];
    const packed = files.map(({ path }) => path);
    expect(packed).toContain("fonts/fonts.css");
    expect(packed).toContain("fonts/OFL.txt");
    expect(packed).toContain("THIRD-PARTY-NOTICES.txt");
    expect(packed.filter((path) => path.endsWith(".woff2")).toSorted()).toEqual(
      faces.map(({ file }) => `fonts/${file}`).toSorted(),
    );
  }, 60_000);

  it("is the family the stylesheet asks for first", () => {
    expect(readFileSync(join(root, "src/base.css"), "utf8")).toMatch(/--sbk-font: "Slack-Lato"/);
  });
});
