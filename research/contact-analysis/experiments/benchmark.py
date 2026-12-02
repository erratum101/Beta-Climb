"""Re-run the worker's visual stages on public The Way Up recordings and score hold-use events."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time

from score import ROOT, SPLITS, compare, reference, totals

DATASET = "https://zenodo.org/api/records/15196867/files/dataset.zip/content"


def fetch(directory, names):
    from remotezip import RemoteZip

    with RemoteZip(DATASET, timeout=160) as archive:
        for name in names:
            participant, color = name.split("_")
            for suffix in (".mp4", "_holdUsage.csv", "_routeAnnotation.json"):
                dest = directory / (name + suffix)
                if dest.exists():
                    continue
                tmp = dest.with_suffix(dest.suffix + ".part")
                tmp.write_bytes(archive.read(f"{participant}/{color}{suffix}"))
                tmp.replace(dest)


def prepare_source(directory, name):
    source = directory / (name + ".mp4")
    probe = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                     "stream=width,height,duration,avg_frame_rate", "-of", "json", str(source)])
    video = json.loads(probe)["streams"][0]
    if (video["width"], video["height"], video["avg_frame_rate"]) != (720, 1280, "25/1"):
        raise ValueError(f"Unexpected input format in {source}")
    if float(video["duration"]) <= 60:
        return source
    trimmed = directory / (name + "-60.mp4")
    if not trimmed.exists():
        # The historical p4 development clip was encoded with the 'fast' preset.
        preset = "fast" if name == "p4_green" else "veryfast"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(source), "-t", "60", "-an",
                        "-c:v", "libx264", "-preset", preset, "-crf", "18", "-pix_fmt", "yuv420p", str(trimmed)],
                       check=True)
    return trimmed


def run_stages(source, out, models, worker_src):
    out.mkdir(parents=True, exist_ok=True)
    normalized = out / "normalized.mp4"
    # --worker-src also supports the original tree used to measure the baseline.
    runner, task_package = "tasks.video_process", "tasks"
    if (worker_src / "core/video_process.py").is_file() and not (worker_src / "tasks/video_process.py").is_file():
        runner, task_package = "core.video_process", "core.tasks"
    stages = [
        ("prepare_video", "PrepareVideoTask", normalized, ()),
        ("detect_holds", "DetectHoldsTask", out / "detect_holds.json", ()),
        ("segment_holds", "SegmentHoldsTask", out / "segment_holds.json", ("detect_holds",)),
        ("track_pose", "TrackPoseTask", out / "track_pose.json", ()),
        ("match_contacts", "MatchContactsTask", out / "match_contacts.json", ("segment_holds", "track_pose")),
        ("infer_route", "InferRouteTask", out / "infer_route.json", ("segment_holds", "match_contacts")),
        ("find_episodes", "FindEpisodesTask", out / "find_episodes.json",
         ("segment_holds", "track_pose", "match_contacts", "infer_route")),
    ]
    elapsed = {}
    for key, cls, dest, inputs in stages:
        start = time.perf_counter()
        deps = json.dumps({dep: str(out / f"{dep}.json") for dep in inputs})
        subprocess.run([sys.executable, "-m", runner, f"{task_package}.{key}", cls,
                        str(source if key == "prepare_video" else normalized), str(dest), str(models), deps],
                       env={**os.environ, "PYTHONPATH": str(worker_src.resolve())}, check=True)
        elapsed[key] = round(time.perf_counter() - start, 3)
    return elapsed


def run_clip(args, name):
    data = args.data / args.split
    out = args.artifacts / args.split / name
    elapsed = run_stages(prepare_source(data, name), out, args.models, args.worker_src)
    wall = json.loads((out / "segment_holds.json").read_text())
    decoded = json.loads((out / "match_contacts.json").read_text())
    scores = compare(decoded["events"], reference(data, name, {"wall": wall}))
    scores["stageSeconds"] = elapsed
    return scores


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("data", type=Path, help="Cache with one subdirectory per split")
    p.add_argument("artifacts", type=Path, help="Directory for this worker version's outputs")
    p.add_argument("--split", choices=list(SPLITS), default="test")
    p.add_argument("--clip", action="append", help="Limit to a named recording within the split")
    p.add_argument("--fetch", action="store_true", help="Download missing source videos and annotations")
    p.add_argument("--models", type=Path, default=ROOT / "frontend/ratpoc/assets/models")
    p.add_argument("--worker-src", type=Path, default=ROOT / "backend/worker/src")
    args = p.parse_args()
    names = args.clip or SPLITS[args.split]
    if not set(names) <= set(SPLITS[args.split]):
        p.error("Selected clip is outside the requested split")
    directory = args.data / args.split
    directory.mkdir(exist_ok=True, parents=True)
    if args.fetch:
        fetch(directory, names)
    scores = {name: run_clip(args, name) for name in names}
    report = {"total": totals(list(scores.values())), "clips": scores}
    (args.artifacts / args.split / "scores.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report["total"], indent=2))


if __name__ == "__main__":
    main()
