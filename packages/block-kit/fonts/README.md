# Fonts

`fonts.css` declares Lato 3.100, the text font Slack serves to Block Kit Builder, as the family
`Slack-Lato` that `--sbk-font` names first. Ten files, five styles in two subsets (Latin and Latin Extended, the ranges `@fontsource/lato` splits Lato into, so no character it covered is lost), are subsets of Slack's own
`lato-3-lato-{regular,bold,black,italic,italic-bold}-<hash>.woff2` (Lato 3.100 by tyPoland Łukasz
Dziedzic, SIL Open Font License 1.1, see `OFL.txt`).

Why not `@fontsource/lato`: it ships Lato 1.104, whose letters are wider or narrower than 3.100's
(184 of the 215 characters its Latin 400 file has in common with the shipped regular file have another advance width, compared by `hmtx` per code point with fontTools), so text wraps
and measures differently from Slack's. On 114 section, context and header fixtures the visual
comparison scores 3.16% mean mismatch with 764 text findings using Fontsource's Lato, and 0.056%
with none using these files.

## How the files were made

The license reserves the name "Lato", and a subset is a modified version, so the family is renamed
"Block Kit Text" in the files' name tables; the glyphs, metrics and features are Lato 3.100's.

The subsets keep everything of Slack's files that changes how Chromium draws them: the TrueType
hinting (`fpgm`, `prep`, `cvt ` and each glyph's instructions) and the glyph names (`post` format 2).
With full hinting, Chromium on Linux rounds a glyph's advance from its hinted outline, so without
the hinting text measures differently: 669px where Slack's file sets the same 15px line at 668px.
(The required visual comparison turns hinting off, `--font-render-hinting=none`, so it can't see
this; CI's `compare, hinting on` job does, see `tools/visual/README.md`.) On macOS the advances
match either way, but without the glyph names the same text draws other pixels. With both, each file
draws pixel for pixel like Slack's on both platforms.

Sizes: each Latin file is 45.2 to 48.7 KB (236.1 KB for the five), each Latin Extended file 86.0 to
95.1 KB (460.2 KB for the five). A page downloads a file only when a character in its range is drawn, so
English text loads the Latin file of each style it uses and nothing else.

```sh
pyftsubset lato-3-lato-regular-e68cf62.woff2 \
  --unicodes="U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD" \
  --layout-features='*' --glyph-names --flavor=woff2 --output-file=block-kit-text-latin-regular.woff2
```

The same command, with the output name to match, makes the other Latin files from the other four
sources, and the same with `--unicodes="U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF"` for `block-kit-text-latin-ext-*`.

then the name records 1, 2, 3, 4 and 6 are set to "Block Kit Text" (fontTools). The ranges are
Fontsource's `latin` and `latin-ext` ones (the Latin range also keeps U+2074, and `fonts.css` leaves U+0131, U+0152-0153 and U+2020 out of the Latin Extended faces, which Fontsource lists in both). The sources are `https://a.slack-edge.com/bv1-13-br/` plus these file
names:

| Style       | Source file                             |
| ----------- | --------------------------------------- |
| regular     | `lato-3-lato-regular-e68cf62.woff2`     |
| bold        | `lato-3-lato-bold-2277bd2.woff2`        |
| black       | `lato-3-lato-black-9aeae44.woff2`       |
| italic      | `lato-3-lato-italic-401849b.woff2`      |
| italic-bold | `lato-3-lato-italic-bold-91b4e8b.woff2` |
