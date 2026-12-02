"""Score cached worker outputs using the project's one-to-one event metric."""
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "frontend/ratpoc"))
import evaluate

SPLITS = {
    "dev": ["p2a_orange", "p3_orange", "p4_green", "p6_orange", "p7_green"],
    "validation": ["p5_orange", "p5_green", "p8_orange", "p8_green"],
    "test": ["p1_orange", "p1_green", "p9_orange", "p9_green", "p10_orange", "p10_green"],
    "extra": ["p2a_green", "p2b_green", "p2b_orange", "p3_green", "p4_orange", "p6_green", "p7_orange"],
}
LIMB = {"leftHand": "lh", "rightHand": "rh", "leftFoot": "lf", "rightFoot": "rf"}


def reference(folder, name, raw, wall=None):
    wall = raw["wall"] if wall is None else wall
    holds = wall["holds"]
    video = wall["video"]
    dims = np.array([video["width"], video["height"]] * 2)
    boxes = evaluate.reference_holds(folder / f"{name}_routeAnnotation.json")
    events, _ = evaluate.reference_events(folder / f"{name}_holdUsage.csv", 25, video["durationSec"])
    pairs = evaluate.assign([[evaluate.box_iou(np.array(h["bbox"]) * dims, g["bbox"]) for g in boxes]
                             for h in holds], 0.3)
    mapping = {holds[i]["id"]: boxes[j]["id"] for i, j in pairs}
    return mapping, events


def compare(events, truth):
    mapping, ref = truth
    pred = [{"limb": LIMB[e["observations"]["limb"]], "reference_hold_id": mapping.get(e["observations"]["holdId"]),
             "start_s": e["startSec"], "end_s": e["endSec"]} for e in events]
    result = {}
    for group, limbs in {"all": LIMB.values(), "hands": ("lh", "rh"), "feet": ("lf", "rf")}.items():
        s = evaluate.event_score([p for p in pred if p["limb"] in limbs], [g for g in ref if g["limb"] in limbs])
        result[group] = {k: v for k, v in s.items() if k not in ("matched_events", "passes_quality")}
    return result


def totals(clips):
    def group_score(group):
        tp, fp, fn = [sum(s[group][k] for s in clips) for k in ("tp", "fp", "fn")]
        return dict(tp=tp, fp=fp, fn=fn, precision=tp / max(1, tp + fp), recall=tp / max(1, tp + fn),
                    f1=2 * tp / max(1, 2 * tp + fp + fn),
                    macro_clip_f1=sum(s[group]["f1"] for s in clips) / max(1, len(clips)))
    return {group: group_score(group) for group in ("all", "hands", "feet")}


def read_raw(folder, name):
    return json.loads((folder / f"{name}-raw.json").read_text())
