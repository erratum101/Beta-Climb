"""Build the age readout WOFF2 using FontTools, NumPy, skia-pathops and Brotli (after npm ci)."""
from pathlib import Path

import numpy as np
import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.basePen import BasePen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables.TupleVariation import TupleVariation
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src/features/onboarding/fonts"
SOURCES = [
    (10, "@fontsource/fredoka", "latin-600"),
    (20, "@fontsource/montserrat-alternates", "latin-500"),
    (35, "@fontsource-variable/inter", "latin-wght"),
    (50, "@fontsource/source-serif-4", "latin-600"),
    (70, "@fontsource/cormorant-garamond", "latin-500"),
    (90, "@fontsource/pinyon-script", "latin-400"),
]


class Outline(BasePen):
    """Flatten the different source curve formats before matching their contours."""
    def __init__(self, glyphs):
        super().__init__(glyphs)
        self.rings = []

    def _moveTo(self, point):
        self.rings.append([np.array(point)])

    def _lineTo(self, point):
        self.rings[-1].append(np.array(point))

    def _qCurveToOne(self, control, end):
        start = self.rings[-1][-1]
        for t in np.linspace(0, 1, 13)[1:]:
            self._lineTo((1-t)**2*start + 2*t*(1-t)*np.array(control) + t*t*np.array(end))

    def _curveToOne(self, a, b, end):
        start = self.rings[-1][-1]
        for t in np.linspace(0, 1, 17)[1:]:
            self._lineTo((1-t)**3*start + 3*t*(1-t)**2*np.array(a)
                         + 3*t*t*(1-t)*np.array(b) + t**3*np.array(end))

    def _closePath(self):
        pass


def area(points):
    x, y = points.T
    return (x @ np.roll(y, -1) - y @ np.roll(x, -1)) / 2


def sample(points, count):
    closed = np.vstack((points, points[0]))
    distances = np.r_[0, np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))]
    steps = np.linspace(0, distances[-1], count, endpoint=False)
    return np.column_stack([np.interp(steps, distances, axis) for axis in closed.T])


def load_digits(package, style, weight=750):
    folder = ROOT / "node_modules" / package
    font = TTFont(next((folder / "files").glob(f"*-{style}-normal.woff2")))
    if "fvar" in font:
        font = instantiateVariableFont(font, {"wght": weight})
    glyphs = font.getGlyphSet()
    alternates = {}
    if package == "@fontsource/cormorant-garamond":
        # The denominator set has closed bowls for both 6 and 9.
        for feature in font["GSUB"].table.FeatureList.FeatureRecord:
            if feature.FeatureTag == "dnom":
                for index in feature.Feature.LookupListIndex:
                    for subtable in font["GSUB"].table.LookupList.Lookup[index].SubTable:
                        alternates.update(getattr(subtable, "mapping", {}))
    digits = []
    for digit in "0123456789":
        # Sources may compose a digit from overlapping solid strokes. Resolve
        # their nonzero fill before assigning outer/counter correspondences.
        silhouette = pathops.Path()
        name = font.getBestCmap()[ord(digit)]
        if digit in "69":
            name = alternates.get(name, name)
        glyphs[name].draw(silhouette.getPen(glyphs))
        silhouette.simplify(clockwise=True)
        pen = Outline(glyphs)
        silhouette.draw(pen)
        rings = [np.array(r) for r in pen.rings if len(r) >= 3]
        outer = max(rings, key=lambda r: abs(area(r)))
        holes = sorted((r for r in rings if r is not outer), key=lambda r: -r[:, 1].mean())
        low, high = outer.min(axis=0), outer.max(axis=0)
        scale = min(735 / (high[1] - low[1]), 615 / (high[0] - low[0]))
        normalized = []
        for i, ring in enumerate([outer, *holes]):
            if (area(ring) > 0) != (i > 0):
                ring = ring[::-1]
            ring = (ring - [(high[0]+low[0])/2, low[1]]) * scale + [320, 0]
            normalized.append(sample(ring, 192 if i == 0 else 96))
        digits.append(normalized)
    return digits


def align_ring(previous, ring):
    shifts = (np.roll(ring, k, axis=0) for k in range(len(ring)))
    ring = min(shifts, key=lambda r: np.sum((r-previous)**2))
    if not np.ptp(ring) or np.all(previous == previous[0]):
        return ring

    # Match turns as well as positions. A serif can occupy a much longer
    # stretch of the perimeter than the corner it grows out of.
    def tangents(points):
        direction = np.roll(points, -2, axis=0) - np.roll(points, 2, axis=0)
        return direction / np.maximum(1, np.linalg.norm(direction, axis=1, keepdims=True))

    cost = np.sum((previous[:, None] - ring[None, :]) ** 2, axis=2)
    cost += 1600 * (1 - tangents(previous) @ tangents(ring).T)
    n = len(ring)
    scores = np.full((n + 1, n + 1), np.inf)
    scores[0, 0] = 0
    steps = np.zeros((n, n), dtype=int)
    for i in range(n):
        for j in range(max(0, i - n//8), min(n, i + n//8 + 1)):
            candidates = (scores[i, j], scores[i, j+1]+360, scores[i+1, j]+360)
            step = int(np.argmin(candidates))
            scores[i+1, j+1] = candidates[step] + cost[i, j]
            steps[i, j] = step
    matches = [[] for _ in range(n)]
    i = j = n - 1
    while i >= 0 and j >= 0:
        matches[i].append(j)
        step = steps[i, j]
        i -= int(step != 2)
        j -= int(step != 1)
    # Retain part of the uniform spacing to avoid bunching adjacent points.
    indices = .75 * np.array([np.mean(m) for m in matches]) + .25 * np.arange(n)
    return np.column_stack([np.interp(indices, np.arange(n), axis) for axis in ring.T])


def compatible(rings_by_face):
    if len({len(rings) for rings in rings_by_face}) != 1:
        raise ValueError("Choose compatible glyphs: a counter cannot morph into a solid stroke.")
    for i in range(1, len(rings_by_face)):
        for slot, ring in enumerate(rings_by_face[i]):
            previous = rings_by_face[i-1][slot]
            rings_by_face[i][slot] = align_ring(previous, ring)
    return [np.rint(np.vstack(rings)).astype(int) for rings in rings_by_face]


def build():
    masters = [load_digits(package, style) for _, package, style in SOURCES]
    # Use closed fours throughout. Collapsing the bowl to a point while
    # growing the open diagonal creates intersecting strokes between masters.
    for index, weight in [(0, 620), (1, 500)]:
        masters[index][4] = load_digits("@fontsource-variable/inter", "latin-wght", weight)[4]
    # The script six is open. Its rotated nine supplies a matching closed bowl.
    masters[-1][6] = [np.array([640, 735]) - ring for ring in masters[-1][9]]
    ages = [age for age, _, _ in SOURCES]
    peaks = [(age-ages[0])/(ages[-1]-ages[0]) for age in ages]
    glyphs = {".notdef": TTGlyphPen(None).glyph()}
    variations = {}
    for digit in range(10):
        rings = [master[digit] for master in masters]
        coordinates = compatible(rings)
        pen = TTGlyphPen(None)
        for ring in rings[0]:
            points = np.rint(ring).astype(int).tolist()
            pen.qCurveTo(*points, None)
            pen.closePath()
        name = f"digit{digit}"
        glyphs[name] = pen.glyph()
        variations[name] = []
        for i in range(1, len(peaks)):
            region = (peaks[i-1], peaks[i], peaks[min(i+1, len(peaks)-1)])
            deltas = [tuple(row) for row in (coordinates[i]-coordinates[0]).tolist()]
            variations[name].append(TupleVariation({"AGES": region}, deltas + [(0, 0)]*4))

    font = FontBuilder(1000, isTTF=True)
    font.setupGlyphOrder(list(glyphs))
    font.setupCharacterMap({ord(str(d)): f"digit{d}" for d in range(10)})
    font.setupGlyf(glyphs)
    font.setupHorizontalMetrics({name: (640, getattr(g, "xMin", 0)) for name, g in glyphs.items()})
    font.setupHorizontalHeader(ascent=875, descent=-225)
    font.setupNameTable({"familyName": "Beta Age Numerals", "styleName": "Regular",
                         "psName": "BetaAgeNumerals-Regular", "fullName": "Beta Age Numerals",
                         "licenseDescription": "SIL Open Font License 1.1. See OFL.txt."})
    font.setupOS2(sTypoAscender=875, sTypoDescender=-225, usWinAscent=875, usWinDescent=225)
    font.setupPost()
    font.setupFvar([("AGES", 10, 10, 90, "Age")], [])
    font.setupGvar(variations)
    notices = []
    for _, package, _ in SOURCES:
        license_text = (ROOT / "node_modules" / package / "LICENSE").read_text(encoding="utf-8")
        notices.append(f"{package}\n{license_text}")
    license_text = "\n\n".join(notices)
    (OUT / "OFL.txt").write_text(license_text, encoding="utf-8")
    font.font["name"].setName(license_text, 13, 3, 1, 0x409)
    font.font.flavor = "woff2"
    font.font.save(OUT / "age-numerals.woff2")


if __name__ == "__main__":
    build()
