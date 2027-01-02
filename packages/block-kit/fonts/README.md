# Fonts

`fonts.css` declares Lato 3.100, the text font Slack serves to Block Kit Builder, as the family
`Slack-Lato` that `--sbk-font` names first. Thirty files, five styles in six subsets, are subsets of Slack's own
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

Sizes: each Latin file is 52.1 to 55.5 KB (270.8 KB for the five), each Latin Extended file 83.7 to
92.6 KB (447.1 KB for the five), each `symbols` file 8.0 to 8.3 KB (40.9 KB for the five), each
`symbols-ext` file 13.9 to 14.6 KB (71.1 KB for the five), each `cyrillic` file 16.3 to 18.9 KB (87.2 KB for the five) and each `greek`
file 18.4 to 19.3 KB (94.1 KB for the five). A page downloads a file only when a character in its range is drawn, so
English text loads the Latin file of each style it uses and nothing else.

```sh
pyftsubset lato-3-lato-regular-e68cf62.woff2 \
  --unicodes="U+0000-00FF,U+0102-0103,U+0110-0111,U+0128-0129,U+0131,U+0152-0153,U+015E-015F,U+0162-0163,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0218-021B,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+1EA0-1EF9,U+2000-206F,U+2074,U+20AB-20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD" \
  --layout-features='*' --glyph-names --no-harfbuzz-repacker --flavor=woff2 --output-file=block-kit-text-latin-regular.woff2
```

The same command, with the output name to match, makes the other Latin files from the other four
sources, and the same with `--unicodes="U+0100-0101,U+0104-010F,U+0112-0127,U+012A-0130,U+0132-0151,U+0154-015D,U+0160-0161,U+0164-0167,U+016A-019F,U+01A2-01AE,U+01B1-0217,U+021C-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EFA-1EFF,U+20A0-20AA,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF"` for `block-kit-text-latin-ext-*`.

Then the name table is replaced by that of the file's last version. It names the family "Block Kit
Text" and leaves out records 16, 17 and 25, where Slack's say "Lato". `pyftsubset` and that step are from
fontTools 4.69.1, which gives every table of the Latin and Latin Extended files byte for byte, except the
date in `head`.
Together the Latin ranges are the ones `@fontsource/lato` 5 splits Lato into, which the files replaced, so no
character it covered was lost: Fontsource's `latin` and `latin-ext` ones, with U+2074 and the rest of
Vietnamese. Each character is in one of the two, where Fontsource lists some in both.

The symbol files are made the same way, with the characters their `unicode-range` in `fonts.css` lists:
the arrows, math signs, shapes, box lines and ☀ of Slack's files in `symbols`, and its superscripts,
subscripts, fractions, circled numbers, №, ℠, ฿ and other signs in `symbols-ext`. They are two files so
a page with only an arrow downloads the small one. Each range lists only characters the files have, so
an emoji or a symbol Lato lacks downloads nothing.

The Latin files have all of Vietnamese (U+1EA0-1EF9, ă, đ, ĩ, ũ, ơ, ư and ₫) and Romanian (ă, ș and ț, and
the ş and ţ of older text) beside the plain and accented letters. Nearly every word mixes them, and text is
kerned only within a file, as said below. Romanian is there because it shares ă with Vietnamese: with ă in
the Latin files and ț in the Latin Extended ones, "Ță" was 1.5px too wide.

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
Letters are another matter: Slack kerns a Latin Extended letter against the plain letter beside it, and
here that pair isn't kerned. At 15px "Żółta łódź płynie, więc sprawdź ostatnią wersję" is 0.9px wider than
in Slack (Chromium, all five styles). Vietnamese and Romanian are as wide as in Slack, because their letters
are in the Latin file. When the Vietnamese ones had files of their own, eight ordinary lines came out 0 to 1.8px wider and one
listing nearly all the letters 3.1 to 3.6px.
Cyrillic and Greek letters are kerned against each other as in Slack. Next to an apostrophe, a digit,
punctuation or a space a pair can be up to about 1px off at 15px: "об'єкт" is 0.31px wider than in Slack
and "г. Тула" 0.83px. The recorded lines of Russian, Ukrainian, Belarusian, Bulgarian, Serbian,
Macedonian and Kazakh have no such pair and draw the same pixels. Greek can be narrower or wider: a line
with much punctuation came out 0.2 to 0.9px narrower, "Άλφα Έψιλον" 1.16px wider.

Having the two languages there costs every page 6.6 to 7.3 KB per style it uses. A page in Vietnamese
downloads one file per style, 54 KB in the regular one, where it took three, 148 KB, and one in Romanian
one where it took two, 139 KB.

A letter that moves also leaves the ones that stay in Latin Extended. Every pair of letters in 16
alphabets that use a moved one or Latin Extended was measured for that (HarfBuzz, all five styles, at 15px):

- Vietnamese, Romanian, Guarani, Kikuyu and Polish lose no kerning.
- Croatian loses at most 0.32px ("Žđ"), Turkish and Azerbaijani 0.24px ("Şğ").
- Between two small letters it's at most 0.38px (Skolt Sami "ǩđ"), elsewhere 0.17px.
- The widest are beside a capital, in pairs that are rare or never written, such as Northern Sami "Ŧđ"
  (1.35px) and Ede "Ưč" (1.81px). Livonian has ț beside ā, ē and ō, up to 1.86px at a capital Ț.

The moved letters are now kerned against the plain ones, which are more common, so lines in these languages
mostly come out as close to Slack's as before or closer. One of three Turkish lines got 0.07px wider, and the
other two came 0.06 and 0.19px closer.

One file per style with every character would kern every language as Slack does, but is 211 to 239 KB,
which every page would download for each style it uses.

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
