"""Compare hold-use predictions to the projected proxy holds and intervals from Kilter Climb Real2Sim."""
import argparse
from itertools import product
import json
from pathlib import Path
import shutil
import sys
from urllib.request import urlopen
import xml.etree.ElementTree as ET

import numpy as np
from scipy.spatial.transform import Rotation

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from benchmark import run_stages
from score import ROOT, compare, evaluate, totals

LIMBS = {"left_hand": "lh", "right_hand": "rh", "left_foot": "lf", "right_foot": "rf"}


def read(path):
    return json.loads(path.read_text())


def fetch_clip(folder, revision, clip_id):
    folder.mkdir(parents=True, exist_ok=True)
    base = f"https://huggingface.co/datasets/knightnemo/kilter-climb-real2sim/resolve/{revision}/clips/{clip_id}"
    for name in ("video.mp4", "scene.xml", "calib.json", "contacts.json"):
        path = folder / name
        if path.exists():
            continue
        partial = path.with_suffix(path.suffix + ".part")
        with urlopen(f"{base}/{name}", timeout=120) as response, partial.open("wb") as output:
            shutil.copyfileobj(response, output)
        partial.replace(path)


def proxy_boxes(scene, calibration):
    rotation = np.asarray(calibration["R"])
    translation = np.asarray(calibration["t"])
    intrinsic = np.asarray(calibration["K"])
    corners = np.asarray(list(product([-1, 1], repeat=3)))
    result = {}
    for obj in ET.parse(scene).findall(".//geom"):
        name = obj.get("name", "")
        if not name.startswith("hold_"):
            continue
        half_size = np.fromstring(obj.attrib["size"], sep=" ")
        position = np.fromstring(obj.attrib["pos"], sep=" ")
        quaternion = np.fromstring(obj.attrib["quat"], sep=" ")
        orientation = Rotation.from_quat(quaternion[[1, 2, 3, 0]]).as_matrix()
        world = (corners * half_size) @ orientation.T + position
        camera = world @ rotation.T + translation
        if np.any(camera[:, 2] <= 0):
            raise ValueError(f"{name} lies behind the camera")
        homogeneous = camera @ intrinsic.T
        uv = homogeneous[:, :2] / homogeneous[:, 2:]
        lo, hi = np.clip([uv.min(axis=0), uv.max(axis=0)], 0, calibration["size"])
        if np.all(hi > lo):
            result[name.removeprefix("hold_")] = np.r_[lo, hi]
    return result


def clip_scores(source, work):
    calib = read(source / "calib.json")
    ref_boxes = proxy_boxes(source / "scene.xml", calib)
    holds = read(work / "segment_holds.json")
    pred = read(work / "match_contacts.json")["events"]
    events = []
    for ref in read(source / "contacts.json")["contacts"]:
        start = ref["t0"] / calib["fps"]
        end = min(ref["t1"] / calib["fps"], holds["video"]["durationSec"])
        if ref["hold"] != "floor" and end > start:
            events.append({"limb": LIMBS[ref["effector"]], "hold_id": ref["hold"], "start_s": start, "end_s": end})
    detected = np.asarray([h["bbox"] for h in holds["holds"]]).reshape(-1, 4) * np.tile(calib["size"], 2)
    names = list(ref_boxes)
    target = np.asarray(list(ref_boxes.values())).reshape(-1, 4)
    overlap = [[evaluate.box_iou(a, b) for b in target] for a in detected]
    detected_centers = (detected[:, :2] + detected[:, 2:]) / 2
    target_centers = (target[:, :2] + target[:, 2:]) / 2
    dist = np.linalg.norm(detected_centers[:, None, :] - target_centers, axis=2)
    relative = dist / np.linalg.norm(target[:, 2:] - target[:, :2], axis=1)
    result = {}
    for method, values, threshold in (("boxIoU030", overlap, .3), ("centerHalfProxyDiagonal", 1 - relative, .5)):
        mapping = {holds["holds"][i]["id"]: names[j] for i, j in evaluate.assign(values, threshold)}
        result[method] = compare(pred, (mapping, events))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clips", type=Path, help="Dataset directory containing one subdirectory per recording")
    parser.add_argument("worker", type=Path, help="Worker stages, grouped by recording ID")
    parser.add_argument("output", type=Path)
    parser.add_argument("--selection", type=Path, default=Path(__file__).with_name("kilter-selection.json"),
                        help="Pinned dataset revision and recordings to evaluate")
    parser.add_argument("--fetch", action="store_true", help="Fetch missing source videos and evaluation files")
    parser.add_argument("--run-worker", action="store_true", help="Run all seven worker stages on each source video")
    parser.add_argument("--worker-src", type=Path, default=ROOT / "backend/worker/src")
    parser.add_argument("--models", type=Path, default=ROOT / "frontend/ratpoc/assets/models")
    args = parser.parse_args()
    selection = read(args.selection)
    clips = {}
    for row in selection["rows"]:
        clip_id = row["id"]
        source, work = args.clips / clip_id, args.worker / clip_id
        if args.fetch:
            fetch_clip(source, selection["revision"], clip_id)
        if args.run_worker:
            run_stages(source / "video.mp4", work, args.models, args.worker_src)
        clips[clip_id] = clip_scores(source, work)
    summary = {key: totals([s[key] for s in clips.values()]) for key in ("boxIoU030", "centerHalfProxyDiagonal")}
    args.output.write_text(json.dumps({"total": summary, "clips": clips}, indent=2) + "\n")
