"""Evaluate a lower MediaPipe detection threshold only on missing poses of an aligned wall."""
import argparse
import json
from pathlib import Path

import cv2
import mediapipe as mp

from replay_way_up import ROOT, SPLITS, compare, decode_events, reference, totals
from score import evaluate
from service.video.media import capture


def retry_missing(video, pose, model):
    missing = [f for f in pose["frames"] if not f["keypoints"] and f["camera"]["state"] == "aligned"]
    if not missing:
        return 0, 0
    options = mp.tasks.vision.PoseLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(model), delegate=mp.tasks.BaseOptions.Delegate.CPU),
        running_mode=mp.tasks.vision.RunningMode.VIDEO, min_pose_detection_confidence=.25)
    recovered = 0
    with capture(video) as cap, mp.tasks.vision.PoseLandmarker.create_from_options(options) as estimator:
        last = -1
        for frame in missing:
            index = round(frame["t"] * pose["video"]["fps"])
            if index - last > 6:
                cap.set(cv2.CAP_PROP_POS_FRAMES, index)
            else:
                for _ in range(index - last - 1):
                    cap.grab()
            ok, image = cap.read()
            if not ok:
                raise ValueError(f"Cannot read frame {index} of {video}")
            last = index
            rgb = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
            result = estimator.detect_for_video(rgb, round(frame["t"] * 1000))
            if result.pose_landmarks:
                recovered += 1
                frame["keypoints"] = [[round(p.x, 5), round(p.y, 5), round(p.visibility, 4), round(p.presence, 4)]
                                      for p in result.pose_landmarks[0]]
    return len(missing), recovered


def score(work, annotations, name, offset, model):
    wall, pose = [json.loads((work / (s + ".json")).read_text()) for s in ("segment_holds", "track_pose")]
    mapping, _ = reference(annotations, name, {"wall": wall})
    events, _ = evaluate.reference_events(annotations / (name + "_holdUsage.csv"), 25, offset + pose["video"]["durationSec"])
    truth = (mapping, [{**e, "start_s": max(0, e["start_s"] - offset), "end_s": e["end_s"] - offset}
                       for e in events if e["end_s"] > offset])
    before = compare(decode_events(wall, pose), truth)
    missing, recovered = retry_missing(work / "normalized.mp4", pose, model)
    after = compare(decode_events(wall, pose), truth) if recovered else before
    return {"missing": missing, "recovered": recovered, "beforeScore": before, "afterScore": after}


def summary(clips):
    held = set(SPLITS["test"] + SPLITS["extra"])
    result = {}
    for section in ("first", "tail"):
        for split in ("developmentAndValidation", "control", "all"):
            rows = []
            for key, row in clips.items():
                part, name, *_ = key.split("-")
                if part == section and (split == "all" or (split == "control") == (name in held)):
                    rows.append(row)
            result[section + "/" + split] = {
                "windows": len(rows), "missing": sum(r["missing"] for r in rows),
                "recovered": sum(r["recovered"] for r in rows),
                **{key: totals([r[key] for r in rows]) for key in ("beforeScore", "afterScore")}}
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("first_artifacts", type=Path, help="Worker outputs arranged by split and recording")
    parser.add_argument("tail_artifacts", type=Path, help="Outputs of score_continuations.py")
    parser.add_argument("output", type=Path)
    parser.add_argument("--model", type=Path, default=ROOT / "frontend/ratpoc/assets/models/pose_landmarker_heavy.task")
    args = parser.parse_args()
    clips = {}
    for split, names in SPLITS.items():
        for name in names:
            clips["first-" + name] = score(args.first_artifacts / split / name, args.data / split, name, 0, args.model)
            for window in sorted(args.tail_artifacts.glob(name + "-*s")):
                start = int(window.name.split("-")[1][:-1])
                clips["tail-" + window.name] = score(window, args.data / split, name, start, args.model)
    args.output.write_text(json.dumps({"summary": summary(clips), "clips": clips}, indent=2) + "\n")
