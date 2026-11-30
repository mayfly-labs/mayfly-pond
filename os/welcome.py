"""Draws the welcome a login shell shows on a Pond, from Mayfly's logo: pixi run welcome ../mayfly/assets/logo.png

It is terminal art in quarter blocks: each character shows 2 by 2 pixels in two colours, the pair that fits them best.
"""
import sys
from itertools import combinations
from pathlib import Path

from PIL import Image

TARGET = Path(__file__).parent / "rootfs/usr/lib/pond/welcome.ans"
COLUMNS = 40
ROWS = COLUMNS // 2  # A character is twice as tall as it is wide.
ESC = "\x1b"
RESET = f"{ESC}[0m"
TEXT = {ROWS // 2 - 2: f"{ESC}[1mMayfly Pond{RESET}", ROWS // 2: "Because every little app needs a home."}
# The block for each set of lit quarters: bit 1 is top left, 2 top right, 4 bottom left, 8 bottom right.
BLOCKS = " ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█"


def ink(colour):
    return f"{ESC}[38;2;{colour[0]};{colour[1]};{colour[2]}m"


def paper(colour):
    return f"{ESC}[48;2;{colour[0]};{colour[1]};{colour[2]}m"


def mean(pixels):
    return tuple(round(sum(pixel[i] for pixel in pixels) / len(pixels)) for i in range(3))


def distance(pixels, colour):
    return sum((pixel[i] - colour[i]) ** 2 for pixel in pixels for i in range(3))


def character(quarters):
    """One character from its four pixels, in the order of BLOCKS' bits. A see-through pixel shows the terminal."""
    solid = [i for i, pixel in enumerate(quarters) if pixel[3] >= 128]
    if not solid:
        return " "
    if len(solid) < 4:
        return ink(mean([quarters[i] for i in solid])) + BLOCKS[sum(1 << i for i in solid)] + RESET
    best = None
    for lit in [*combinations(range(4), 1), *combinations(range(4), 2)]:
        front, back = [quarters[i] for i in lit], [quarters[i] for i in range(4) if i not in lit]
        cost = distance(front, mean(front)) + distance(back, mean(back))
        if best is None or cost < best[0]:
            best = (cost, lit, mean(front), mean(back))
    _, lit, front, back = best
    return ink(front) + paper(back) + BLOCKS[sum(1 << i for i in lit)] + RESET


def welcome(image):
    pixels = image.convert("RGBA").resize((COLUMNS * 2, ROWS * 2), Image.LANCZOS).load()
    lines = [""]
    for row in range(ROWS):
        x, y = range(0, COLUMNS * 2, 2), 2 * row
        characters = [character([pixels[c, y], pixels[c + 1, y], pixels[c, y + 1], pixels[c + 1, y + 1]]) for c in x]
        while characters and characters[-1] == " ":
            characters.pop()
        line = "".join(characters)
        if row in TEXT:
            line += " " * (COLUMNS - len(characters)) + "   " + TEXT[row]
        lines.append("  " + line if line else "")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: welcome.py <Mayfly's logo.png>")
    TARGET.write_text(welcome(Image.open(sys.argv[1])))
