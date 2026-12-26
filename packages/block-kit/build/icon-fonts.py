"""
Writes src/elements/IconFonts.css: fonts of one character each, for the icons that are characters in
Slack too: the calendar, clock, envelope and link in a field, and the magnifying glass in a data
table's filter.

    uvx --from 'fonttools[woff]==4.69.1' python packages/block-kit/build/icon-fonts.py

The outlines are our own. The calendar is an eight-sided frame with two holes and eight day dots,
tuned against Slack's pixels on Linux at 13px and 15px. The others have the numbers of their
`-character` in tools/visual/src/iconFit/fits.json. None of them come from Slack's icon font.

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

# The others sit in a 20-unit box, as their svgs do. The text's line is rounded to whole pixels, so the
# baseline is 2px above the box's foot at 15px, and 3px at 20px.
UNIT, BASELINE_15, BASELINE_20 = EM / 20, 20 - 2 * 20 / 15, 20 - 3
# The envelope and the link were recorded in a box on half a pixel, from which the browser moves them half
# a pixel down. Their numbers are from the box.
BASELINE_FIELD = BASELINE_15 - 20 / 15 / 2


class Drawing:
    """Contours of lines and arcs. Angles are in turns, clockwise from the right."""

    def __init__(self, baseline):
        self.pen, self.baseline = TTGlyphPen(None), baseline

    def at(self, x, y, radius=0, angle=0):
        """The point at a distance from another, at an angle."""
        x += radius * math.cos(angle * 2 * math.pi)
        y += radius * math.sin(angle * 2 * math.pi)
        return round(x * UNIT), round((self.baseline - y) * UNIT)

    def move(self, *point):
        self.pen.moveTo(self.at(*point))

    def line(self, *point):
        self.pen.lineTo(self.at(*point))

    def arc(self, x, y, radius, start, turn, curves=None):
        """Goes on around a point, from an angle, in curves of an eighth of a turn or less."""
        curves = curves or math.ceil(abs(turn) * 8 - 0.001)
        step = turn / curves
        corner = radius / math.cos(step * math.pi)
        for i in range(curves):
            to = start + (i + 1) * step
            self.pen.qCurveTo(self.at(x, y, corner, to - step / 2), self.at(x, y, radius, to))

    def circle(self, x, y, radius, way):
        """Of 24 curves, the first of which starts five eighths of a curve on. The shape is the same with
        fewer or from elsewhere, but the grays Linux draws at 13px are further from Slack's."""
        corner = radius / math.cos(math.pi / 24)
        points = [self.at(x, y, corner, way * (i + 0.625) / 24) for i in range(24)]
        self.pen.qCurveTo(*points, None)
        self.pen.closePath()

    def ring(self, x, y, radius, width):
        self.circle(x, y, radius + width / 2, 1)
        # Drawn the other way round, so it cuts out.
        self.circle(x, y, radius - width / 2, -1)

    def close(self):
        self.pen.closePath()


X, Y, RADIUS, RING = 9.99, 10.33, 8.24, 1.51
HAND_X, HAND_Y, HAND_UP, HAND_RIGHT, HAND = 9.75, 10.59, 6.08, 13.76, 1.5

clock = Drawing(BASELINE_15)
clock.ring(X, Y, RADIUS, RING)
half = HAND / 2
clock.move(HAND_X - half, HAND_UP)
clock.arc(HAND_X, HAND_UP, half, 1 / 2, 1 / 2)
clock.line(HAND_X + half, HAND_Y - half)
clock.line(HAND_RIGHT, HAND_Y - half)
clock.arc(HAND_RIGHT, HAND_Y, half, -1 / 4, 1 / 2)
clock.line(HAND_X, HAND_Y + half)
clock.arc(HAND_X, HAND_Y, half, 1 / 4, 1 / 4)
clock.close()

# The envelope: a rounded frame, and a flap on the same middle.
ENVELOPE_X, ENVELOPE_Y, WIDTH, HEIGHT, CORNER, FRAME = 10, 9.67, 16.5, 12.51, 1.98, 1.5
FLAP_WIDTH, FLAP_TOP, FLAP_FOOT, FLAP = 9.55, 6.89, 10.96, 1.48
# The flap's ends are drawn this much lower, 0.045px at 15px. On Linux, at one device pixel to a CSS
# pixel, their grays are then closer to Slack's.
FLAP_LOWER = 0.06

envelope = Drawing(BASELINE_FIELD)
for out, way in (FRAME / 2, 1), (-FRAME / 2, -1):
    radius = CORNER + out
    x, y = WIDTH / 2 - CORNER, HEIGHT / 2 - CORNER
    # Around the corners, clockwise from the upper right one, or back.
    corners = [(x, -y, -1 / 4), (x, y, 0), (-x, y, 1 / 4), (-x, -y, 1 / 2)]
    for i, (x, y, angle) in enumerate(corners[::way]):
        start = angle if way == 1 else angle + 1 / 4
        first = envelope.move if i == 0 else envelope.line
        first(ENVELOPE_X + x, ENVELOPE_Y + y, radius, start)
        envelope.arc(ENVELOPE_X + x, ENVELOPE_Y + y, radius, start, way / 4, 4)
    envelope.close()
flap_top = FLAP_TOP + FLAP_LOWER
slope = math.atan2(FLAP_FOOT - flap_top, FLAP_WIDTH / 2) / 2 / math.pi
left, right = ENVELOPE_X - FLAP_WIDTH / 2, ENVELOPE_X + FLAP_WIDTH / 2
half = FLAP / 2
envelope.move(left, flap_top, half, slope - 1 / 4)
envelope.line(ENVELOPE_X, FLAP_FOOT - half / math.cos(slope * 2 * math.pi))
envelope.line(right, flap_top, half, -slope - 1 / 4)
envelope.arc(right, flap_top, half, -slope - 1 / 4, 1 / 2)
envelope.line(ENVELOPE_X, FLAP_FOOT, half, -slope + 1 / 4)
envelope.arc(ENVELOPE_X, FLAP_FOOT, half, -slope + 1 / 4, 2 * slope)
envelope.line(left, flap_top, half, slope + 1 / 4)
envelope.arc(left, flap_top, half, slope + 1 / 4, 1 / 2)
envelope.close()

# The link: two open links on a diagonal, the second the first turned half around. A link goes around a
# line beside that diagonal: a short side, half a circle, the long side and a part of a circle. FAR,
# NEAR and START are where along the diagonal the circles are and the short side starts, from the middle.
LINK_X, LINK_Y, BESIDE, LINK_RADIUS = 10, 9.67, 0, 3.25
FAR, NEAR, START, TURN, LINK = 5.67, 1.01, 4.1, 99.78, 1.51

link = Drawing(BASELINE_FIELD)
for turned in 0, 1 / 2:

    def circle_at(along):
        """The middle of a circle on the line beside the diagonal."""
        x = LINK_X + along * math.cos((turned - 1 / 8) * 2 * math.pi)
        y = LINK_Y + along * math.sin((turned - 1 / 8) * 2 * math.pi)
        x += BESIDE * math.cos((turned + 1 / 8) * 2 * math.pi)
        return x, y + BESIDE * math.sin((turned + 1 / 8) * 2 * math.pi)

    def between(along, angle):
        """The middle of the line's round end, on such a circle."""
        x, y = circle_at(along)
        x += LINK_RADIUS * math.cos(angle * 2 * math.pi)
        return x, y + LINK_RADIUS * math.sin(angle * 2 * math.pi)

    half, short, long, turn = LINK / 2, turned - 3 / 8, turned + 1 / 8, TURN / 360
    outside, inside = LINK_RADIUS + half, LINK_RADIUS - half
    link.move(*circle_at(START), outside, short)
    link.line(*circle_at(FAR), outside, short)
    link.arc(*circle_at(FAR), outside, short, 1 / 2)
    link.line(*circle_at(NEAR), outside, long)
    link.arc(*circle_at(NEAR), outside, long, turn)
    link.arc(*between(NEAR, long + turn), half, long + turn, 1 / 2)
    link.arc(*circle_at(NEAR), inside, long + turn, -turn)
    link.line(*circle_at(FAR), inside, long)
    link.arc(*circle_at(FAR), inside, long, -1 / 2)
    link.line(*circle_at(START), inside, short)
    link.arc(*between(START, short), half, short + 1 / 2, 1 / 2)
    link.close()

# The magnifying glass of a data table's filter: a ring, and a handle that goes on from it.
SEARCH_X, SEARCH_Y, GLASS, RIM, HANDLE, SEARCH = 9.74, 9.75, 3.5, 1.5, 2.52, 1.51

search = Drawing(BASELINE_20)
search.circle(SEARCH_X, SEARCH_Y, GLASS - RIM / 2, -1)
outside, half = GLASS + RIM / 2, SEARCH / 2
# Half the part of the ring that the handle covers.
covered = math.asin(half / outside) / 2 / math.pi
end = [middle + (GLASS + HANDLE) * math.sqrt(1 / 2) for middle in (SEARCH_X, SEARCH_Y)]
search.move(SEARCH_X, SEARCH_Y, outside, 1 / 8 + covered)
search.arc(SEARCH_X, SEARCH_Y, outside, 1 / 8 + covered, 1 - 2 * covered, 24)
search.line(*end, half, -1 / 8)
search.arc(*end, half, -1 / 8, 1 / 2)
search.close()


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
fonts = {
    "calendar": calendar,
    "clock": clock.pen.glyph(),
    "envelope": envelope.pen.glyph(),
    "link": link.pen.glyph(),
    "search": search.pen.glyph(),
}
css = f"/* Generated by build/icon-fonts.py ({drawing}), which holds the drawings. Our own icons, not Slack's glyphs. */\n"
css += "\n".join(font_face(f"sbk-{name}", glyph) for name, glyph in fonts.items())
(Path(__file__).parent.parent / "src/elements/IconFonts.css").write_text(css)
