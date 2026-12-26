"""
Writes src/elements/IconFonts.css: two fonts of one character each, the date field's calendar and the
time field's clock.

    uvx --from 'fonttools[woff]==4.69.1' python packages/block-kit/build/icon-fonts.py

The outlines are our own. The calendar is an eight-sided frame with two holes and eight day dots,
tuned against Slack's pixels on Linux at 13px and 15px. The clock is a ring and an L-shaped hand,
with the numbers of `clock-character` in tools/visual/src/iconFit/fits.json. None of them come from
Slack's icon font.

They're fonts, not svgs, because browsers place text by their own rules: on a whole pixel of the
screen, which one depending on the browser, the text's size and how sharp the screen is. In a field on
half a pixel, Chromium also draws a character with font hinting off, and on a whole pixel with it on.
Without the fonts the fields show an svg (FontIcon.css).
"""

import base64
import hashlib
import io
import math
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import newTable
from fontTools.ttLib.tables.ttProgram import Program

# U+200A, hair space: blank and a pixel or two wide in any other font, so without ours the field
# shows its svg instead (FontIcon.css).
CHARACTER = 0x200A

# How far the text's line goes above and below the baseline: 0.85 and 0.15 of its size, as in Slack's
# font. A browser rounds both, which decides the pixel a character lands on. At 15px on a screen of two
# device pixels to a CSS pixel that is 4.5 device pixels below the baseline, right between two. The
# engines only round it as they do for Slack's font when it's this little over.
EM, ASCENT, DESCENT = 16384, 13927, 2458

# The calendar sits in a 15-unit box, with y down and the baseline 2.1 above its foot.
CALENDAR, CALENDAR_BASELINE = EM / 15, 12.9
# The frame: its outer edges, and where the cut corners start.
LEFT, TOP, RIGHT, BOTTOM = 0.75, 0.8, 14.25, 14.35
CORNER_X, CORNER_TOP, CORNER_BOTTOM = 2, 2.05, 13.35
# The holes above and below the header bar.
HOLE_LEFT, HOLE_RIGHT = 1.9, 13.1
HOLES = [(2.05, 3.85), (5.05, 13.3)]
# The day dots' middles; the first row starts at the second column.
COLUMNS, ROWS = [4.5, 7.5, 10.5], [6.95, 9.1, 11.3]
DOT_WIDTH, DOT_HEIGHT = 1.1, 1.5

pen = TTGlyphPen(None)


def outline(points):
    (first, *rest) = [(round(x * CALENDAR), round((CALENDAR_BASELINE - y) * CALENDAR)) for x, y in points]
    pen.moveTo(first)
    for point in rest:
        pen.lineTo(point)
    pen.closePath()


def rectangle(left, top, right, bottom):
    return [(left, top), (right, top), (right, bottom), (left, bottom)]


outline(
    [
        (CORNER_X, TOP),
        (15 - CORNER_X, TOP),
        (RIGHT, CORNER_TOP),
        (RIGHT, CORNER_BOTTOM),
        (15 - CORNER_X, BOTTOM),
        (CORNER_X, BOTTOM),
        (LEFT, CORNER_BOTTOM),
        (LEFT, CORNER_TOP),
    ]
)
for top, bottom in HOLES:
    # Drawn the other way round, so it cuts out.
    outline(rectangle(HOLE_LEFT, top, HOLE_RIGHT, bottom)[::-1])
for row, y in enumerate(ROWS):
    for x in COLUMNS[1:] if row == 0 else COLUMNS:
        w, h = DOT_WIDTH / 2, DOT_HEIGHT / 2
        outline(rectangle(x - w, y - h, x + w, y + h))

calendar = pen.glyph()

# The clock sits in a 20-unit box, as its svg does. The baseline is 2px above the box's foot at 15px.
X, Y, RADIUS, RING = 9.99, 10.33, 8.24, 1.51
HAND_X, HAND_Y, HAND_UP, HAND_RIGHT, HAND = 9.75, 10.59, 6.08, 13.76, 1.5
CLOCK, CLOCK_BASELINE = EM / 20, 20 - 2 * 20 / 15

pen = TTGlyphPen(None)


def at(x, y, radius=0, angle=0):
    """The point at a distance from another, at an angle in turns, clockwise from the right."""
    x += radius * math.cos(angle * 2 * math.pi)
    y += radius * math.sin(angle * 2 * math.pi)
    return round(x * CLOCK), round((CLOCK_BASELINE - y) * CLOCK)


def circle(radius, way):
    # Of 24 curves, the first of which starts five eighths of a curve on. The shape is the same with
    # fewer or from elsewhere, but the grays Linux draws at 13px are further from Slack's.
    corner = radius / math.cos(math.pi / 24)
    pen.qCurveTo(*[at(X, Y, corner, way * (i + 0.625) / 24) for i in range(24)], None)
    pen.closePath()


def bend(x, y, start, eighths):
    """Goes on around a point of the hand, from an angle in eighths of a turn."""
    for i in range(start, start + eighths):
        corner = HAND / 2 / math.cos(math.pi / 8)
        pen.qCurveTo(at(x, y, corner, (i + 0.5) / 8), at(x, y, HAND / 2, (i + 1) / 8))


circle(RADIUS + RING / 2, 1)
# Drawn the other way round, so it cuts out.
circle(RADIUS - RING / 2, -1)
pen.moveTo(at(HAND_X - HAND / 2, HAND_UP))
bend(HAND_X, HAND_UP, 4, 4)
pen.lineTo(at(HAND_X + HAND / 2, HAND_Y - HAND / 2))
pen.lineTo(at(HAND_RIGHT, HAND_Y - HAND / 2))
bend(HAND_RIGHT, HAND_Y, -2, 4)
pen.lineTo(at(HAND_X, HAND_Y + HAND / 2))
bend(HAND_X, HAND_Y, 2, 2)
pen.closePath()
clock = pen.glyph()


def font_face(family, glyph):
    glyphs = {".notdef": TTGlyphPen(None).glyph(), "icon": glyph}
    builder = FontBuilder(EM, isTTF=True)
    builder.setupGlyphOrder(list(glyphs))
    builder.setupCharacterMap({CHARACTER: "icon"})
    builder.setupGlyf(glyphs)
    builder.setupHorizontalMetrics({".notdef": (EM, 0), "icon": (EM, glyph.xMin)})
    builder.setupHorizontalHeader(ascent=ASCENT, descent=-DESCENT)
    builder.setupNameTable({"familyName": family, "styleName": "Regular"})
    builder.setupOS2(
        sTypoAscender=ASCENT,
        sTypoDescender=-DESCENT,
        sTypoLineGap=0,
        usWinAscent=ASCENT,
        usWinDescent=DESCENT,
    )
    builder.setupPost(keepGlyphNames=False)
    # With hinting on, FreeType reshapes a font that has no program of its own (up to 7 bytes counts as
    # none), which moves the icon's lines. This one asks for ordinary dropout control and changes
    # nothing: PUSHW 511, SCANCTRL, PUSHB 4, SCANTYPE, PUSHB 0, POP.
    prep = newTable("prep")
    prep.program = Program()
    prep.program.fromBytecode(bytes([0xB8, 0x01, 0xFF, 0x85, 0xB0, 0x04, 0x8D, 0xB0, 0x00, 0x21]))
    builder.font["prep"] = prep
    # A fixed date (the end of 2025, in seconds since 1904), so the same drawing gives the same file.
    builder.font["head"].created = builder.font["head"].modified = 3849984000
    builder.font.recalcTimestamp = False
    builder.font.flavor = "woff2"
    file = io.BytesIO()
    builder.font.save(file)
    print(f"{family}: {len(file.getvalue())} bytes of WOFF2")
    data = base64.b64encode(file.getvalue()).decode()
    return f"""@font-face {{
  font-family: "{family}";
  src: url("data:font/woff2;base64,{data}")
    format("woff2");
}}
"""


# Which version of this file drew them, so a test can tell when the two no longer agree.
drawing = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()[:12]
css = f"""/* Generated by build/icon-fonts.py ({drawing}), which holds the drawings. Our own calendar and clock, not Slack's glyphs. */
{font_face("sbk-calendar", calendar)}
{font_face("sbk-clock", clock)}"""
(Path(__file__).parent.parent / "src/elements/IconFonts.css").write_text(css)
