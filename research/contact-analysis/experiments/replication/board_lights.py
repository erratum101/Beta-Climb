"""Exploratory LED evidence for KilterBoard video. Used only in research replays."""

import cv2
import numpy as np


def mark_board_lights(frame, holds):
    """Measure coloured rim lighting on a predominantly neutral training board."""
    if not holds or sum(h["color"] == "unknown" for h in holds) < .8 * len(holds):
        return
    height, width = frame.shape[:2]
    peaks = []
    for hold in holds:
        left, top, right, bottom = np.asarray(hold["bbox"]) * [width, height, width, height]
        # On a Kilter Board the light can sit just outside the plastic.
        dx, dy = .15 * (right - left), .15 * (bottom - top)
        crop = frame[max(0, int(top - dy)):min(height, int(np.ceil(bottom + dy))),
                     max(0, int(left - dx)):min(width, int(np.ceil(right + dx)))]
        if not crop.size:
            peaks.append(np.zeros(4))
            continue
        b, g, r = cv2.split(crop.astype(np.float32))
        chroma = np.stack([np.minimum(g - r, b - r), np.minimum(g - r, g - b),
                           np.minimum(b - g, r - g), np.minimum(r - b, g - b)], axis=-1)
        peaks.append(np.percentile(chroma, 95, axis=(0, 1)))
    # Subtract the wall's typical colour cast in each channel. Require a pattern
    # of middle (cyan), start (green) and finish (magenta) lights before using it.
    excess = np.asarray(peaks) - np.percentile(peaks, 75, axis=0)
    cyan, green, magenta, _ = (excess > 25).sum(axis=0)
    if cyan >= 3 and green and magenta:
        for hold, contrast in zip(holds, excess.max(axis=1), strict=True):
            if contrast > 0:
                hold["lightContrast"] = float(contrast)
