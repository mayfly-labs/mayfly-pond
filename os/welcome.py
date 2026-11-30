"""Draws the welcome a login shell shows on a Pond, from Mayfly's logo: pixi run welcome ../mayfly/assets/logo.svg

It is terminal art. A character of the logo shows 2 by 2 pixels in two colours, so the logo's thin lines are drawn
thicker first: as they are, they fall between the pixels and smudge. The name is in pixels of its own.

A Pond ships those quarter blocks because every terminal font has them. Sextants are finer, 2 by 3 pixels, and need a
font from 2020 or later. To see whether a terminal has one: pixi run welcome ../mayfly/assets/logo.svg sextants
out/welcome.ans, then cat out/welcome.ans.
"""
import io
import re
import sys
import unicodedata
from pathlib import Path

import cairosvg
import numpy as np
from PIL import Image

TARGET = Path(__file__).parent / "rootfs/usr/lib/pond/welcome.ans"
COLUMNS, ROWS = 40, 20  # A character is twice as tall as it is wide.
ACROSS, DOWN = 8, 24  # How finely a character is sampled before its pixels are chosen.
SIDE = 256  # The logo's own width and height.
ESC = "\x1b"
RESET = f"{ESC}[0m"
# The pixels to a character, across and down, and what the logo needs to survive them, in its own units: how thick
# its tails, legs and antenna are, how thick the wing's veins, the eye's radius, how wide each segment of the abdomen
# is against its own width, and how far up the mayfly moves so that its eye falls in one row of pixels. At 2 by 2
# the segments overlap and the abdomen is whole: the gaps between them are too thin to draw evenly.
DRAWINGS = {
    "quarters": {"pixels": (2, 2), "line": 4.5, "vein": 3, "eye": 3, "segment": 1.15, "rise": 2},
    "sextants": {"pixels": (2, 3), "line": 3.6, "vein": 2.4, "eye": 3, "segment": 0.85, "rise": 0},
}
# A line or a dot is the smaller of a character's two colours. Losing a sample of it costs this many times what
# growing it by one does, so thin lines stay whole.
KEEP = 1.8
# The name, in pixels as wide as a character and half as tall, and the colours it runs through, top to bottom.
NAME = """
#...#...............##.#
##.##..............#...#
#.#.#..###..#...#.###..#..#...#
#...#.....#.#...#..#...#..#...#
#...#..####.#...#..#...#..#...#
#...#.#...#.#...#..#...#..#...#
#...#..####..####..#....#..####
................#.............#
.............###...........###

####..................#
#...#.................#
#...#..###..####...####
####..#...#.#...#.#...#
#.....#...#.#...#.#...#
#.....#...#.#...#.#...#
#......###..#...#..####
""".strip("\n").split("\n")
DUSK = [(0xFF, 0xE7, 0xA8), (0xFF, 0x9A, 0x52), (0xE2, 0x47, 0x5E)]
# The tagline, as in the README: "pond" is there, faint and struck through, and "home" after it.
TAGLINE = ["Because every little app", f"needs a {ESC}[2;9mpond{RESET} home."]


def change(svg, pattern, replacement, times=1):
    svg, found = re.subn(pattern, replacement, svg)
    if found != times:
        sys.exit(f"Mayfly's logo has changed: {pattern} is in it {found} times, not {times}")
    return svg


def thicker(svg, line, vein, eye, segment, rise, down):
    """The logo, redrawn for pixels that are SIDE / (ROWS * down) of its units tall."""
    pixel = SIDE / (ROWS * down)
    svg = change(svg, r"translate\(128 124\) scale", f"translate(128 {124 - rise}) scale")
    svg = change(svg, r'(<g fill="none" stroke-width=")2\.5(">)', rf"\g<1>{line}\2")  # tails
    svg = change(svg, r'(<g fill="none" stroke-width=")3(">)', rf"\g<1>{line}\2")  # legs
    svg = change(svg, r'(L44,134" fill="none" stroke-width=")2\.5(")', rf"\g<1>{line}\2")  # antenna
    svg = change(svg, r'(stroke-width=")1\.4(" opacity="0\.6")', rf"\g<1>{vein}\2")
    # Five veins that thick would fill the wing: the second and the fourth go.
    svg = change(svg, r'\s*<path d="M(?:90|98),144 L\d+,\d+"/>', "", times=2)
    svg = change(svg, r'(<circle cx="57" cy="147" r=")3\.2(")', rf"\g<1>{eye}\2")
    svg = change(
        svg,
        r'<rect x="(-[\d.]+)" (y="-[\d.]+") width="([\d.]+)"',
        lambda found: f'<rect x="{float(found[1]) * segment}" {found[2]} width="{float(found[3]) * segment}"',
        times=7,
    )
    # The lines on the water are each one row of pixels, evenly apart.
    first, apart = int(214 / pixel), round(12 / pixel)
    rows = iter(range(first, first + 3 * apart, apart))
    svg = change(svg, r'(<g stroke="#FFF3D1" stroke-width=")4(")', rf"\g<1>{pixel}\2")
    return change(svg, r'(<path d="M\d+,)\d+( H\d+"/>)', lambda found: f"{found[1]}{(next(rows) + 0.5) * pixel}{found[2]}", times=3)


def patterns(across, down):
    """Every way to light a character's pixels, as the samples each lights. Bit i is pixel i, across then down."""
    lit = np.zeros((1 << across * down, DOWN, ACROSS), bool)
    for bits in range(len(lit)):
        for i in range(across * down):
            if bits >> i & 1:
                x, y = i % across, i // across
                lit[bits, y * DOWN // down:(y + 1) * DOWN // down, x * ACROSS // across:(x + 1) * ACROSS // across] = True
    return lit.reshape(len(lit), -1)


def blocks(across, down):
    """The character for each of those patterns."""
    if (across, down) == (2, 2):
        return " ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█"
    older = {0: " ", 21: "▌", 42: "▐", 63: "█"}
    lit = ["".join(str(i + 1) for i in range(6) if bits >> i & 1) for bits in range(64)]
    return [older.get(bits) or unicodedata.lookup(f"BLOCK SEXTANT-{lit[bits]}") for bits in range(64)]


def two_colours(colours):
    """Splits a character's samples into two groups by colour: which are in the first, and each group's colour."""
    a = colours[((colours - colours.mean(0)) ** 2).sum(1).argmax()]
    b = colours[((colours - a) ** 2).sum(1).argmax()]
    for _ in range(6):
        first = ((colours - a) ** 2).sum(1) <= ((colours - b) ** 2).sum(1)
        if first.all() or not first.any():
            break
        a, b = colours[first].mean(0), colours[~first].mean(0)
    return first, a, b


def character(samples, lit):
    """A character's pattern, ink and paper, from its samples. No colour is the terminal's own."""
    colours, solid = samples[:, :3], samples[:, 3] >= 128
    if not solid.any():
        return 0, None, None
    if (~solid).mean() > 1 / 32:  # The logo's edge.
        bits = (lit != solid).sum(1).argmin()
        return bits, colours[solid].mean(0) if bits else None, None
    first, a, b = two_colours(colours)
    if ((a - b) ** 2).sum() < 30:
        return 0, None, colours.mean(0)
    if first.mean() > 0.5:
        first, a, b = ~first, b, a
    bits = ((lit & ~first).sum(1) + KEEP * (~lit & first).sum(1)).argmin()
    return (0, None, a) if lit[bits].all() else (bits, a if bits else None, b)


def name():
    """The name's characters, row by row: a character is two of its pixels, one above the other."""
    def colour(y):
        at = y / (len(NAME) - 1) * (len(DUSK) - 1)
        low, high = DUSK[int(at)], DUSK[min(int(at) + 1, len(DUSK) - 1)]
        return tuple(low[i] + (high[i] - low[i]) * (at - int(at)) for i in range(3))

    def pixel(x, y):
        return y < len(NAME) and x < len(NAME[y]) and NAME[y][x] == "#"

    rows = []
    for y in range(0, len(NAME), 2):
        row = []
        for x in range(max(map(len, NAME))):
            upper, lower = pixel(x, y), pixel(x, y + 1)
            if upper:
                row.append(("▀", colour(y), colour(y + 1) if lower else None))
            else:
                row.append(("▄", colour(y + 1), None) if lower else (" ", None, None))
        rows.append(row)
    return rows


def written(characters):
    """A row of characters as text. The colours are said only where they change."""
    def said(code, colour):
        return "" if colour is None else f"{ESC}[{code};2;{round(colour[0])};{round(colour[1])};{round(colour[2])}m"

    text, now = "", ("", "")
    for block, ink, paper in characters:
        colours = (said(38, ink) if block != " " else now[0], said(48, paper))
        if colours != now:
            text += RESET + colours[0] + colours[1]
            now = colours
        text += block
    return text + (RESET if now != ("", "") else "")


def welcome(svg, drawing):
    (across, down), changes = drawing["pixels"], {key: value for key, value in drawing.items() if key != "pixels"}
    png = cairosvg.svg2png(bytestring=thicker(svg, down=down, **changes).encode(), output_width=1920, output_height=1920)
    image = Image.open(io.BytesIO(png)).convert("RGBA").resize((COLUMNS * ACROSS, ROWS * DOWN), Image.BOX)
    samples = np.asarray(image).astype(float)
    lit, block = patterns(across, down), blocks(across, down)
    title = name()
    beside = {row: written(title[i]) for i, row in enumerate(range((ROWS - len(title) - 1 - len(TAGLINE)) // 2, ROWS))
              if i < len(title)}
    beside |= {max(beside) + 2 + i: text for i, text in enumerate(TAGLINE)}
    lines = [""]
    for row in range(ROWS):
        characters = []
        for column in range(COLUMNS):
            here = samples[row * DOWN:(row + 1) * DOWN, column * ACROSS:(column + 1) * ACROSS].reshape(-1, 4)
            bits, ink, paper = character(here, lit)
            characters.append((block[bits], ink, paper))
        while characters and characters[-1][0] == " " and characters[-1][2] is None:
            characters.pop()
        line = "  " + written(characters)
        if row in beside:
            line += " " * (COLUMNS - len(characters) + 3) + beside[row]
        lines.append(line.rstrip())
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    if len(sys.argv) not in (2, 4) or len(sys.argv) == 4 and sys.argv[2] not in DRAWINGS:
        sys.exit("usage: welcome.py <Mayfly's logo.svg> [quarters|sextants <file to write>]")
    drawing, target = (sys.argv[2], Path(sys.argv[3])) if len(sys.argv) == 4 else ("quarters", TARGET)
    target.write_text(welcome(Path(sys.argv[1]).read_text(), DRAWINGS[drawing]))
