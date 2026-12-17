# Fonts

`fonts.css` declares Lato 3.100, the text font Slack serves to Block Kit Builder, as the family
`Slack-Lato` that `--sbk-font` names first. The five files are Latin subsets of Slack's own
`lato-3-lato-{regular,bold,black,italic,italic-bold}-<hash>.woff2` (Lato 3.100 by tyPoland Łukasz
Dziedzic, SIL Open Font License 1.1, see `OFL.txt`).

Why not `@fontsource/lato`: it ships Lato 1.104, whose letters are wider or narrower than 3.100's
(168 of the 215 Latin glyphs it shares with Slack's file have another advance width), so text wraps
and measures differently from Slack's. On 114 section, context and header fixtures the visual
comparison scores 3.16% mean mismatch with 764 text findings using Fontsource's Lato, and 0.056%
with none using these files.

## How the files were made

The license reserves the name "Lato", and a subset is a modified version, so the family is renamed
"Block Kit Text" in the files' name tables; the glyphs, metrics and features are Lato 3.100's.

```sh
pyftsubset lato-3-lato-regular-e68cf62.woff2 \
  --unicodes="U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD" \
  --layout-features='*' --no-hinting --flavor=woff2 --output-file=block-kit-text-latin-regular.woff2
```

then the name records 1, 2, 3, 4 and 6 are set to "Block Kit Text" (fontTools). The range is the
one Fontsource's Latin files cover. The sources are `https://a.slack-edge.com/bv1-13-br/` plus the
file names above.
