"""Audit the held-out contact events by annotated occlusion, duration and matching failure."""
import argparse
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path
import re

import numpy as np

from replay_way_up import SPLITS, decode_events, reference
from score import LIMB, evaluate


def occlusions(path, duration, truth):
    """Fraction of each scored interval that the coach marked occluded; frame ranges are inclusive."""
    fractions = []
    with path.open(newline="") as source:
        for row in list(csv.reader(source))[1:]:
            label = re.fullmatch(r"(lh|rh|lf|rf)\s*(\d+)", row[0].strip())
            start = int(row[1])
            end = min(int(row[2]) + 1, duration * 25)
            if not label or start >= end:
                continue
            event = truth[len(fractions)]
            assert (event["limb"], event["hold_id"]) == (label[1], int(label[2]))
            assert np.allclose([start, end], [event["start_s"] * 25, event["end_s"] * 25])
            spans = []
            for part in filter(None, (s.strip() for s in row[3].split(","))):
                interval = re.fullmatch(r"(\d+)(?:\s*-\s*(\d+))?", part)
                first, last = int(interval[1]), int(interval[2] or interval[1])
                spans.append((max(start, first), min(end, last + 1)))
            covered, cursor = 0, start
            for left, right in sorted(spans):
                covered += max(0, right - max(left, cursor))
                cursor = max(right, cursor)
            fractions.append(covered / (end - start))
    assert len(fractions) == len(truth)
    return fractions


def missed_reference(overlap, same_pair, mapped):
    if not mapped:
        return "hold_missing_from_automatic_map"
    if not same_pair.any():
        return "same_limb_never_assigned_this_hold"
    best = overlap[same_pair].max()
    if best == 0:
        return "same_pair_only_at_disjoint_times"
    return "same_pair_temporal_iou_below_0.50" if best < .5 else "one_to_one_collision"


def extra_prediction(pred, refs, overlap, same_pair):
    if pred["reference_hold_id"] is None:
        return "predicted_hold_has_no_reference_map_match"
    paired = overlap[same_pair]
    if len(paired) and paired.max() >= .5:
        return "one_to_one_collision"
    if len(paired) and paired.max() > 0:
        return "same_pair_temporal_iou_below_0.50"
    simultaneous = [r for r, score in zip(refs, overlap) if score >= .5]
    if any(r["hold_id"] == pred["reference_hold_id"] for r in simultaneous):
        return "same_hold_different_limb_with_temporal_iou_0.50"
    if any(r["limb"] == pred["limb"] for r in simultaneous):
        return "same_limb_different_hold_with_temporal_iou_0.50"
    return "other_unmatched_prediction"


def audit(events, truth, mapping, hidden, counts):
    predicted = [{"limb": LIMB[e["observations"]["limb"]], "reference_hold_id": mapping.get(e["observations"]["holdId"]),
                  "start_s": e["startSec"], "end_s": e["endSec"]} for e in events]
    timed = np.array([[evaluate.temporal_iou(p, r) for r in truth] for p in predicted]).reshape(len(predicted), len(truth))
    same = np.array([[(p["limb"], p["reference_hold_id"]) == (r["limb"], r["hold_id"]) for r in truth]
                     for p in predicted], dtype=bool).reshape(timed.shape)
    matches = evaluate.assign(np.where(same, timed, 0), .5)
    hits, used = {j for _, j in matches}, {i for i, _ in matches}
    mapped = set(mapping.values())
    for j, (event, fraction) in enumerate(zip(truth, hidden)):
        duration = event["end_s"] - event["start_s"]
        # Event times are multiples of 1/25 except when clipped at the video boundary.
        bucket = "under_2s" if duration < 2 - 1e-8 else "2_to_under_5s" if duration < 5 - 1e-8 else "at_least_5s"
        occ = "no_marked_occlusion" if fraction == 0 else "under_half_marked" if fraction < .5 else "at_least_half_marked"
        limb = "hands" if event["limb"].endswith("h") else "feet"
        for group in (limb, "all"):
            for category in ("duration/" + bucket, "occlusion/" + occ):
                row = counts[group + "/" + category]
                row["reference"] += 1
                row["tp"] += int(j in hits)
            if j not in hits:
                reason = missed_reference(timed[:, j], same[:, j], event["hold_id"] in mapped)
                counts[group + "/false_negatives"][reason] += 1
    for i, pred in enumerate(predicted):
        if i not in used:
            reason = extra_prediction(pred, truth, timed[i], same[i])
            limb = "hands" if pred["limb"].endswith("h") else "feet"
            for group in (limb, "all"):
                counts[group + "/false_positives"][reason] += 1


def run(data, artifacts):
    versions = {"baseline": defaultdict(Counter), "candidate": defaultdict(Counter)}
    for split in ("test", "extra"):
        for name in SPLITS[split]:
            folder = artifacts / split / name
            wall, pose, saved = [json.loads((folder / (stage + ".json")).read_text())
                                 for stage in ("segment_holds", "track_pose", "match_contacts")]
            mapping, truth = reference(data / split, name, {"wall": wall})
            hidden = occlusions(data / split / (name + "_holdUsage.csv"), wall["video"]["durationSec"], truth)
            audit(saved["events"], truth, mapping, hidden, versions["baseline"])
            audit(decode_events(wall, pose), truth, mapping, hidden, versions["candidate"])
    return {"clips": SPLITS["test"] + SPLITS["extra"],
            "occlusionSource": "https://zenodo.org/records/15196867",
            "occlusion": "Coach marks frames where over half of the extremity is hidden. Count these frames as a fraction of the scored interval.",
            "duration": "Duration of the ground-truth event clipped to the evaluated video, in seconds. Groups apply to recall.",
            "matching": "One global exact limb/hold one-to-one match per clip. Categories subdivide those matches without rerunning assignment.",
            "falsePositiveOrder": ["unmapped prediction", "one-to-one collision", "same pair with insufficient temporal IoU",
                                   "simultaneous different limb on this hold", "simultaneous different hold for this limb", "other"],
            "interpretation": "Error groups describe observable relationships to the annotations. A different limb or hold at the same time does not establish causation.",
            "counts": versions}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("artifacts", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_text(json.dumps(run(args.data, args.artifacts), indent=2, sort_keys=True) + "\n")
