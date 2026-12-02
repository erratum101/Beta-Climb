"""Refit the 18-feature hand and foot contact models on annotated development recordings."""

import argparse
import json
import sys
from pathlib import Path
from time import perf_counter

import numpy as np
from scipy.ndimage import median_filter, uniform_filter1d
from scipy.optimize import minimize
from scipy.spatial import cKDTree
from scipy.special import softmax


FEATURES = (
    "dist", "dx", "dy", "abs_x", "abs_y", "edge_distance", "tip_dist", "joint_dist",
    "trend_dist", "dwell", "speed", "visibility", "w", "h", "confidence",
    "separation", "stability", "off_axis",
)
LIMBS = {"leftHand": "lh", "rightHand": "rh", "leftFoot": "lf", "rightFoot": "rf"}
DEV_CLIPS = ("p2a_orange", "p3_orange", "p4_green", "p6_orange", "p7_green")
PARAMS = {"mode": "learn-soft", "change": 18.0, "bias": -0.4}


def pose_tracks(frames, dimensions):
    """Historical training representation: interpolate coordinates, exclude missing times from the loss."""
    points = np.full((len(frames), 33, 4), np.nan, dtype=np.float32)
    for index, frame in enumerate(frames):
        if frame["keypoints"] and frame["camera"]["state"] == "aligned":
            observation = np.asarray(frame["keypoints"], dtype=np.float32)
            points[index, :, :observation.shape[1]] = observation
    valid = np.isfinite(points[:, 0, 0])
    points[:, :, :2] *= dimensions
    timeline = np.arange(len(frames))
    for joint in range(33):
        for coordinate in range(4):
            series = points[:, joint, coordinate]
            known = np.flatnonzero(np.isfinite(series))
            if len(known):
                series[:] = np.interp(timeline, known, series[known])
    points = np.nan_to_num(points)
    torso = np.linalg.norm((points[:, 11, :2] + points[:, 12, :2]
                            - points[:, 23, :2] - points[:, 24, :2]) / 2, axis=1)
    return points, np.clip(median_filter(torso, size=7), 12, 600), valid


def candidates(wall, pose):
    """Yield the ordered candidate hold indices and feature rows for each limb."""
    holds, frames = wall["holds"], pose["frames"]
    if not holds or not frames:
        raise ValueError("Each training recording must include sampled pose times and at least one hold")
    dims = np.array([wall["video"]["width"], wall["video"]["height"]], dtype=np.float32)
    boxes = np.asarray([hold["bbox"] for hold in holds], dtype=np.float32) * np.tile(dims, 2)
    centers = (boxes[:, :2] + boxes[:, 2:]) / 2
    extents = np.maximum(1, boxes[:, 2:] - boxes[:, :2])
    confidence = np.array([hold.get("confidence", .5) for hold in holds])
    tree = cKDTree(centers)
    points, torso, valid = pose_tracks(frames, dims)
    times = np.asarray([frame["t"] for frame in frames])
    dt = np.median(np.diff(times)) if len(times) > 1 else .1
    if dt <= 0 or np.any(np.diff(times) <= 0):
        raise ValueError("Sample times must be strictly increasing")
    timeline = np.arange(len(times))
    radius = max(1, round(.2 / dt))
    left = np.maximum(timeline - radius, 0)
    right = np.minimum(timeline + radius, len(times) - 1)
    k = min(12, len(holds))

    for limb in LIMBS:
        side = int(limb.startswith("right"))
        foot = limb.endswith("Foot")
        tip_index = (31 if foot else 19) + side
        origin_index = (29 if foot else 15) + side
        joint_index = (27 if foot else 15) + side
        tip = points[:, tip_index, :2]
        axis = tip - points[:, origin_index, :2]
        contact = tip + .22 * axis
        if foot:
            contact[:, 1] += .035 * torso
        smoothed = median_filter(contact, size=(3, 1))
        mean_contact = uniform_filter1d(smoothed, max(1, round(.5 / dt)), axis=0, mode="nearest")
        speed = np.linalg.norm(smoothed[right] - smoothed[left], axis=1) / torso
        speed = speed / np.maximum(times[right] - times[left], .01)
        jitter = np.linalg.norm(contact - mean_contact, axis=1) / torso
        ids = tree.query(mean_contact, k=k)[1].reshape(len(times), k)
        relative = (centers[None] - contact[:, None]) / torso[:, None, None]
        scale = extents[None] / torso[:, None, None]
        dist = np.linalg.norm(relative, axis=2)
        edge = np.linalg.norm(np.maximum(np.abs(relative) - scale / 2, 0), axis=2)
        trend = uniform_filter1d(np.minimum(dist, 1), max(1, round(1 / dt)), axis=0, mode="nearest")
        dwell = uniform_filter1d(np.exp(-.5 * (edge / .125) ** 2), max(1, round(.9 / dt)), axis=0, mode="nearest")
        row = timeline[:, None]
        dx, dy = relative[row, ids].transpose(2, 0, 1)
        width, height = scale[row, ids].transpose(2, 0, 1)
        direct = dist[row, ids]
        to_tip = np.linalg.norm(centers[ids] - tip[:, None], axis=2) / torso[:, None]
        to_joint = np.linalg.norm(centers[ids] - points[:, joint_index, None, :2], axis=2) / torso[:, None]
        axis = axis / np.maximum(np.linalg.norm(axis, axis=1, keepdims=True), 1)
        off_axis = np.abs(dx * axis[:, None, 1] - dy * axis[:, None, 0])
        closest = np.partition(direct, min(1, k - 1), axis=1)[:, :2]
        separation = closest.max(axis=1, keepdims=True) - direct
        features = np.stack([
            direct, dx if side else -dx, dy, np.abs(dx), np.abs(dy), edge[row, ids],
            to_tip, to_joint, trend[row, ids], dwell[row, ids], np.broadcast_to(speed[:, None], ids.shape),
            np.broadcast_to(points[:, tip_index, 2, None], ids.shape), width, height, confidence[ids],
            separation, np.broadcast_to(jitter[:, None], ids.shape), off_axis,
        ], axis=2).astype(np.float32)
        yield limb, ids, np.clip(features, -4, 4), valid


def training_rows(cache, name, annotation_fps, evaluator, artifacts=None):
    if artifacts:
        wall = json.loads((artifacts / name / "segment_holds.json").read_text())
        pose = json.loads((artifacts / name / "track_pose.json").read_text())
    else:
        raw = json.loads((cache / f"{name}-raw.json").read_text())
        wall, pose = raw["wall"], raw["pose"]
    ground_truth = evaluator.reference_holds(cache / f"{name}_routeAnnotation.json")
    events, skipped = evaluator.reference_events(cache / f"{name}_holdUsage.csv", annotation_fps, pose["video"]["durationSec"])
    dims = [wall["video"]["width"], wall["video"]["height"]] * 2
    overlaps = [[evaluator.box_iou(np.asarray(hold["bbox"]) * dims, ref["bbox"]) for ref in ground_truth]
                for hold in wall["holds"]]
    inverse = {ground_truth[j]["id"]: i for i, j in evaluator.assign(overlaps, .3)}
    times = np.array([frame["t"] for frame in pose["frames"]])
    for limb, ids, features, valid in candidates(wall, pose):
        target = np.full(len(times), -1)
        for event in events:
            if event["limb"] == LIMBS[limb]:
                interval = (times >= event["start_s"]) & (times < event["end_s"])
                target[interval] = inverse.get(event["hold_id"], -2)
        for event in skipped:
            if event["limb"] == LIMBS[limb]:
                target[(times >= event["start_s"]) & (times < event["end_s"])] = -2
        matches = ids == target[:, None]
        found = matches.any(axis=1)
        # Null contact remains in training. Exclude unidentifiable and missing candidates.
        include = valid & ((target == -1) | found)
        choices = np.where(found[include], 1 + matches[include].argmax(axis=1), 0)
        yield ("foot" if limb.endswith("Foot") else "hand"), features[include], choices


def fit_group(rows):
    # The historical training cache has twelve candidates per observation.
    if len({features.shape[1] for features, _ in rows}) != 1:
        raise ValueError("Each clip must supply the same candidate-pool size; the original training used twelve")
    x = np.concatenate([features for features, _ in rows]).astype(np.float64)
    y = np.concatenate([choices for _, choices in rows])
    if not len(y):
        raise ValueError("No valid training observations in this limb group")
    mean = x.mean(axis=(0, 1))
    deviation = x.std(axis=(0, 1)).clip(.04)
    x = (x - mean) / deviation
    index = np.arange(len(y))

    def loss(params):
        weights, intercept = params[:-1], params[-1]
        logits = np.einsum("nkf,f->nk", x, weights) + intercept
        probs = softmax(np.column_stack((np.zeros(len(y)), logits)), axis=1)
        value = -np.log(probs[index, y].clip(1e-12)).mean() + .01 * np.dot(weights, weights)
        probs[index, y] -= 1
        residual = probs[:, 1:] / len(y)
        gradient = np.r_[np.einsum("nk,nkf->f", residual, x) + .02 * weights, residual.sum()]
        return value, gradient

    fit = minimize(loss, np.zeros(len(FEATURES) + 1), method="L-BFGS-B", jac=True, options={"maxiter": 65})
    if not fit.success:
        raise RuntimeError(f"Optimization failed: {fit.message}")
    weights = fit.x[:-1] / deviation
    return {"w": weights.tolist(), "intercept": float(fit.x[-1] - np.dot(weights, mean))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True, help="Project root containing frontend/ratpoc/evaluate.py")
    parser.add_argument("--cache", type=Path, required=True, help="Directory of development raw JSON, route JSON, hold usage CSV")
    parser.add_argument("--artifacts", type=Path, help="Development stage artifacts from benchmark.py; defaults to raw JSON in --cache")
    parser.add_argument("--output", type=Path, required=True, help="Fitted JSON, with the same schema as coefficients.json")
    parser.add_argument("--clip", action="append", help="Repeat per development clip; default: the five original recordings")
    parser.add_argument("--annotation-fps", type=float, default=25, help="Frame rate of the manual event annotations")
    parser.add_argument("--reference", type=Path, help="Optional original JSON to compare after fitting")
    args = parser.parse_args()
    if args.annotation_fps <= 0:
        parser.error("Annotation FPS must be positive")
    clips = args.clip or DEV_CLIPS
    if len(set(clips)) != len(clips):
        parser.error("Duplicate training clip")
    if args.reference and args.reference.resolve() == args.output.resolve():
        parser.error("Reference and output must be different paths")

    sys.path.insert(0, str(args.repo.resolve() / "frontend/ratpoc"))
    import evaluate

    started = perf_counter()
    observations = {"hand": [], "foot": []}
    for name in clips:
        for group, features, choices in training_rows(args.cache, name, args.annotation_fps, evaluate, args.artifacts):
            observations[group].append((features, choices))
    model = {group: fit_group(rows) for group, rows in observations.items()}
    config = {"model": model, "params": PARAMS}
    log = {"clips": list(clips), "features": len(FEATURES), "observations":
           {g: sum(len(choices) for _, choices in rows) for g, rows in observations.items()}}
    if args.reference:
        reference = json.loads(args.reference.read_text())
        if reference["params"] != PARAMS:
            raise ValueError("Temporal decoding parameters differ from supplied reference")
        differences = []
        for group in model:
            actual = np.r_[model[group]["w"], model[group]["intercept"]]
            expected = np.r_[reference["model"][group]["w"], reference["model"][group]["intercept"]]
            if actual.shape != expected.shape:
                raise ValueError(f"Reference feature count differs for {group}")
            differences.extend(np.abs(actual - expected))
        error = float(np.max(differences))
        log["max_abs_parameter_error"] = error
        if not np.isfinite(error) or error > 1e-6:
            raise ValueError(f"Model differs from reference (maximum absolute error {error})")
    args.output.write_text(json.dumps(config, indent=2) + "\n")
    log["seconds"] = round(perf_counter() - started, 3)
    print(json.dumps(log))


if __name__ == "__main__":
    main()
