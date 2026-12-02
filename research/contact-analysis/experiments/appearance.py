"""LOPO ablation of a small RGB verifier on events proposed by the frozen baseline."""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from scipy.optimize import minimize
from scipy.special import expit

from score import SPLITS, compare, evaluate, LIMB, read_raw, reference, totals


def color_change(video_path, frames, holds, hold_ids):
    """For each hold, compare 25 in-mask pixels to their usual colour across aligned frames."""
    cap = cv2.VideoCapture(str(video_path))
    fps = cap.get(cv2.CAP_PROP_FPS)
    dims = np.array([cap.get(cv2.CAP_PROP_FRAME_WIDTH), cap.get(cv2.CAP_PROP_FRAME_HEIGHT)])
    positions = []
    for hold in holds:
        if hold["id"] not in hold_ids:
            continue
        polygon = np.rint(np.array(hold["polygon"]) * dims).astype(np.int32)
        x, y, w, h = cv2.boundingRect(polygon)
        mask = np.zeros((h, w), np.uint8)
        cv2.fillPoly(mask, [polygon - [x, y]], 1)
        ry, rx = np.nonzero(mask)
        idx = np.linspace(0, len(rx) - 1, 25).astype(int)
        positions.append((hold["id"], rx[idx] + x, ry[idx] + y))
    if not positions:
        cap.release()
        return {}
    cols = np.clip(np.stack([p[1] for p in positions]), 0, int(dims[0]) - 1)
    rows = np.clip(np.stack([p[2] for p in positions]), 0, int(dims[1]) - 1)
    index = 0
    samples = []
    for frame in frames:
        wanted = round(frame["t"] * fps)
        while index < wanted:
            if not cap.grab():
                raise ValueError(f"Early end of video at {index}")
            index += 1
        ok, image = cap.read()
        if not ok:
            raise ValueError(f"Cannot decode {video_path} at {wanted}")
        index += 1
        samples.append(image[rows, cols])
    cap.release()
    rgb = np.asarray(samples, dtype=np.float32)
    aligned = np.array([f["camera"]["state"] == "aligned" for f in frames])
    if not aligned.any():
        return {}
    background = np.median(rgb[aligned][::5], axis=0)
    distance = np.abs(rgb - background).mean(axis=-1)
    changed_fraction = np.mean(distance > 20, axis=2)
    return {p[0]: changed_fraction[:, i] for i, p in enumerate(positions)}


def examples(raw, truth, video):
    events = raw["decoded"]["events"]
    times = np.array([f["t"] for f in raw["pose"]["frames"]])
    changes = color_change(video, raw["pose"]["frames"], raw["wall"]["holds"],
                           {e["observations"]["holdId"] for e in events})
    mapping, gt = truth
    predictions = [{"limb": LIMB[e["observations"]["limb"]], "reference_hold_id": mapping.get(e["observations"]["holdId"]),
                    "start_s": e["startSec"], "end_s": e["endSec"]} for e in events]
    y = np.zeros(len(events))
    for i, _ in evaluate.event_score(predictions, gt)["matched_events"]:
        y[i] = 1
    features = []
    for e in events:
        obs = e["observations"]
        duration = e["endSec"] - e["startSec"]
        inside = (times >= e["startSec"]) & (times < e["endSec"])
        series = changes.get(obs["holdId"], np.zeros(len(times)))
        during = series[inside]
        if not len(during):
            during = np.zeros(1)
        features.append([np.log1p(duration), obs["observedSec"] / duration,
                         obs["lowVisibilitySec"] / duration, float("Foot" in obs["limb"]),
                         during.mean(), np.quantile(during, .75), during.mean() - np.median(series)])
    return np.array(features).reshape(-1, 7), y


def probabilities(x, y, test):
    mean, scale = x.mean(axis=0), np.maximum(x.std(axis=0), .05)
    x = (x - mean) / scale
    def loss(w):
        logits = x @ w[:-1] + w[-1]
        beta = .05
        value = np.mean(np.logaddexp(0, logits) - y * logits) + beta * (w[:-1] @ w[:-1]) / 2
        err = (expit(logits) - y) / len(y)
        return value, np.r_[x.T @ err + beta * w[:-1], err.sum()]
    w = minimize(loss, np.zeros(x.shape[1] + 1), jac=True, method="L-BFGS-B").x
    return expit((test - mean) / scale @ w[:-1] + w[-1])


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("output", type=Path)
    args = p.parse_args()
    clips = []
    for name in SPLITS["dev"]:
        folder = args.cache / "dev"
        raw = read_raw(folder, name)
        truth = reference(folder, name, raw)
        x, y = examples(raw, truth, folder / f"{name}-normalized.mp4")
        clips.append((name, x, y, raw["decoded"]["events"], truth))
    report = {}
    for width, variant in ((4, "geometry"), (7, "geometry_rgb")):
        rows = {}
        for name, x, _, events, truth in clips:
            train = [v for v in clips if v[0] != name]
            proba = probabilities(np.concatenate([v[1][:, :width] for v in train]),
                                  np.concatenate([v[2] for v in train]), x[:, :width])
            for cutoff in (.30, .50, .70):
                accepted = [e for e, prob in zip(events, proba, strict=True) if prob >= cutoff]
                rows.setdefault(str(cutoff), {})[name] = compare(accepted, truth)
        report[variant] = {k: {"total": totals(list(v.values())), "clips": v} for k, v in rows.items()}
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    for k, score in report.items():
        print(k, {v: round(s["total"]["all"]["f1"], 3) for v, s in score.items()})


if __name__ == "__main__":
    main()
