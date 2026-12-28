# Fonts

`fonts.css` declares Lato 3.100, the text font Slack serves to Block Kit Builder, as the family
`Slack-Lato` that `--sbk-font` names first. Thirty-five files, five styles in seven subsets, are subsets of Slack's own
`lato-3-lato-{regular,bold,black,italic,italic-bold}-<hash>.woff2` (Lato 3.100 by tyPoland Łukasz
Dziedzic, SIL Open Font License 1.1, see `OFL.txt`).

Why not `@fontsource/lato`: version 5 shipped Lato 1.104, whose letters are wider or narrower than 3.100's
(184 of the 215 characters its Latin 400 file has in common with the shipped regular file have another advance width, compared by `hmtx` per code point with fontTools), so text wraps
and measures differently from Slack's. On 114 section, context and header fixtures the visual
comparison scores 3.16% mean mismatch with 764 text findings using that Lato, and 0.056%
with none using these files.

Version 6 ships Lato 2.015, which is much closer but not the same. Of the 225 characters its Latin
files share with the shipped ones, at most 5 have another advance width in the regular, bold, italic
and bold italic styles, each by 1/2000 em. In the black style 173 do, by up to 36/2000 em. The
outlines and hinting differ in every style.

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
95.1 KB (460.2 KB for the five), each `symbols` file 8.0 to 8.3 KB (40.9 KB for the five), each
`symbols-ext` file 13.9 to 14.6 KB (71.1 KB for the five), each `vietnamese` file 9.2 to 9.4 KB
(46.5 KB for the five), each `cyrillic` file 16.3 to 18.9 KB (87.2 KB for the five) and each `greek`
file 18.4 to 19.3 KB (94.1 KB for the five). A page downloads a file only when a character in its range is drawn, so
English text loads the Latin file of each style it uses and nothing else.

```sh
pyftsubset lato-3-lato-regular-e68cf62.woff2 \
  --unicodes="U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD" \
  --layout-features='*' --glyph-names --flavor=woff2 --output-file=block-kit-text-latin-regular.woff2
```

The same command, with the output name to match, makes the other Latin files from the other four
sources, and the same with `--unicodes="U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF"` for `block-kit-text-latin-ext-*`.

Then the name records 1, 2, 3, 4 and 6 are set to "Block Kit Text". `pyftsubset` and
that step are from fontTools 4.69.1. The Latin ranges are the ones `@fontsource/lato` 5 splits Lato into, which the files replaced, so no character it covered was lost:
Fontsource's `latin` and `latin-ext` ones (the Latin range also keeps U+2074, and `fonts.css` leaves U+0131, U+0152-0153 and U+2020 out of the Latin Extended faces, which Fontsource lists in both).

The symbol files are made the same way, with the characters their `unicode-range` in `fonts.css` lists:
the arrows, math signs, shapes, box lines and ☀ of Slack's files in `symbols`, and its superscripts,
subscripts, fractions, circled numbers, №, ℠, ฿ and other signs in `symbols-ext`. They are two files so
a page with only an arrow downloads the small one. Each range lists only characters the files have, so
an emoji or a symbol Lato lacks downloads nothing.

The `vietnamese` files are made the same way with U+1EA0-1EF1, the letters only Vietnamese uses. Its
other letters (ă, đ, ê, ơ, ư and the like) are in the Latin and Latin Extended files.

The `cyrillic` files have U+0400-045F and the letters Ukrainian and Kazakh add to it, which covers
Russian, Ukrainian, Belarusian, Bulgarian, Serbian, Macedonian and Kazakh. The `greek` files have
modern (monotonic) Greek. Rare Cyrillic letters (161 characters, 26 KB in the regular style) and the
accented vowels of ancient Greek (233 characters, 11 KB) are left out.

All files but the Latin and Latin Extended ones also take `--glyphs=X,o`. macOS adjusts how it draws every glyph of a font by its X and its o, so
without those two the same characters came out in slightly different pixels than from Slack's file; with
them they are identical in all five styles. Their `unicode-range` leaves the two letters out, so no
page draws text from them.

Text is kerned within a file, not between two. Slack's Lato kerns no symbol against the Latin files'
characters except ∙ next to L or l and ℠ next to some letters (measured with HarfBuzz for each pair, in
all five styles), so an arrow next to a letter or a ≤ next to a digit sits where Slack has it.
Letters are another matter: Slack kerns a Latin Extended or Vietnamese letter against the plain letter
beside it, and here that pair isn't kerned. Eight ordinary lines of Vietnamese came out 0 to 1.8px wider
than Slack's at 15px, and a line listing nearly all the letters 3.2 to 3.6px (HarfBuzz, all five styles).
Cyrillic and Greek letters are kerned against each other as in Slack. Next to an apostrophe, a digit,
punctuation or a space a pair can be up to about 1px off at 15px: "об'єкт" is 0.31px wider than in Slack
and "г. Тула" 0.83px. The recorded lines of Russian, Ukrainian, Belarusian, Bulgarian, Serbian,
Macedonian and Kazakh have no such pair and draw the same pixels. Greek can be narrower or wider: a line
with much punctuation came out 0.2 to 0.9px narrower, "Άλφα Έψιλον" 1.16px wider.

Two other ways to split the files were measured:

- One file per style with every character kerns as Slack does, but is 211 to 239 KB, which every page
  would download for each style it uses. A Latin file is 45 to 49 KB.
- The 82 Vietnamese letters in the Latin Extended file leave the same eight lines exactly as wide: the
  pairs that aren't kerned are the ones with plain letters, which are in the Latin file. They would add
  3.3 to 4.2 KB per style to every Polish or Czech page.

Still left out of the subsets: ancient Greek, rare Cyrillic, combining accents and ligatures.

The sources are `https://a.slack-edge.com/bv1-13-br/` plus these file
names:

| Style       | Source file                             |
| ----------- | --------------------------------------- |
| regular     | `lato-3-lato-regular-e68cf62.woff2`     |
| bold        | `lato-3-lato-bold-2277bd2.woff2`        |
| black       | `lato-3-lato-black-9aeae44.woff2`       |
| italic      | `lato-3-lato-italic-401849b.woff2`      |
| italic-bold | `lato-3-lato-italic-bold-91b4e8b.woff2` |
