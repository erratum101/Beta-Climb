"""Score the blinded visual readings against published contact intervals, one worker version at a time."""
import argparse
from collections import Counter
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from score import evaluate

HERE = Path(__file__).resolve().parent


def read(path):
    return json.loads(path.read_text())


def readings():
    # Both original files are kept in the form in which the independent readings were frozen.
    data = read(HERE / "visual-evaluation.json")
    width, height = data["dimensions"]
    for clip_id, clip in data["recordings"].items():
        for time, *targets in clip["samples"]:
            for limb, target in zip(data["limbs"], targets, strict=True):
                if target in clip["boxes"]:
                    box = [v / length for v, length in zip(clip["boxes"][target], (width, height) * 2, strict=True)]
                    yield clip_id, time, limb, "contact", box
                else:
                    yield clip_id, time, limb, "air" if target == "free" else "ambiguous", None
    for clip in read(HERE / "blind-kilter-labels.json")["clips"]:
        for sample in clip["samples"]:
            for limb, mark in sample["limbs"].items():
                box = clip["holds"][mark["target"]]["bbox"] if mark["state"] == "contact" else None
                yield clip["id"], sample["t"], limb, mark["state"], box


def score(worker):
    artifacts = {}
    counts = Counter()
    rows = []
    for clip_id, time, limb, state, box in readings():
        if clip_id not in artifacts:
            work = worker / clip_id
            events = read(work / "match_contacts.json")["events"]
            bounds = {h["id"]: h["bbox"] for h in read(work / "segment_holds.json")["holds"]}
            artifacts[clip_id] = events, bounds
        events, bounds = artifacts[clip_id]
        active = [e["observations"]["holdId"] for e in events
                  if e["observations"]["limb"] == limb and e["startSec"] <= time < e["endSec"]]
        if len(active) > 1:
            raise ValueError(f"Competing predictions on {clip_id} at {time}s for {limb}")
        iou = evaluate.box_iou(bounds[active[0]], box) if box and active else None
        if state == "contact":
            outcome = "noContactPublished" if iou is None else "correctHold" if iou >= .3 else "wrongHold"
        elif state == "air":
            outcome = "spuriousWhileFree" if active else "noContactWhileFree"
        else:
            outcome = "unscored"
        counts[outcome] += 1
        rows.append([clip_id, time, limb, state, active[0] if active else None,
                     round(iou, 4) if iou is not None else None, outcome])
    return {"counts": dict(counts), "rows": rows}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("worker", type=Path, help="One artifact directory per clip ID")
    p.add_argument("output", type=Path)
    args = p.parse_args()
    result = score(args.worker)
    args.output.write_text(json.dumps(result, indent=1) + "\n")
    print(json.dumps(result["counts"]))
