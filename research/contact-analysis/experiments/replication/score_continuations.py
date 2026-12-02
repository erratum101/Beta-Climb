"""Test the unseen remainder of every The Way Up recording longer than 60 s."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from runpy import run_path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from benchmark import run_stages
from score import ROOT, SPLITS, compare, evaluate, reference, totals

sys.path.insert(0, str(ROOT / "backend/worker/src"))
from service.video.models import PoseTrack, WallMap


def load_entry_decoder(path: Path, legacy: bool = False):
    """Adapt the historical decoder to the event dictionaries consumed by the scorer."""
    contacts = run_path(str(path))["contacts"]

    def decode_events(wall, pose):
        if legacy:
            return contacts(wall, pose)["events"]
        track = contacts(WallMap.model_validate(wall), PoseTrack.model_validate(pose))
        return [event.model_dump(mode="json", by_alias=True, exclude_unset=True) for event in track.events]

    return decode_events


def frame_count(source):
    output = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
        "stream=nb_frames,avg_frame_rate,width,height", "-of", "json", str(source)])
    stream = json.loads(output)["streams"][0]
    if (stream["width"], stream["height"], stream["avg_frame_rate"]) != (720, 1280, "25/1"):
        raise ValueError(f"Unexpected source video format in {source}")
    return int(stream["nb_frames"])


def run_window(job, args, previous):
    annotations, name, first, last = job
    key = f"{name}-{first // 25}s"
    out = args.work / key
    out.mkdir(parents=True, exist_ok=True)
    source = out / "source.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-y", "-ss", str(first / 25),
                    "-i", str(annotations / (name + ".mp4")), "-frames:v", str(last - first),
                    "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", str(source)], check=True)
    if frame_count(source) != last - first:
        raise ValueError(f"Window length changed for {key}")
    run_stages(source, out, args.models, ROOT / "backend/worker/src")
    wall, pose, result = (json.loads((out / (s + ".json")).read_text())
                          for s in ("segment_holds", "track_pose", "match_contacts"))
    mapping, _ = reference(annotations, name, {"wall": wall})
    events, _ = evaluate.reference_events(annotations / (name + "_holdUsage.csv"), 25, last / 25)
    # A contact across a cut is scored on its visible part in each independent upload.
    truth = (mapping, [{**event, "start_s": max(0, event["start_s"] - first / 25),
                        "end_s": event["end_s"] - first / 25}
                       for event in events if event["end_s"] > first / 25])
    baseline = previous(wall, pose)
    return key, {"recording": name, "startFrame": first, "endFrameExclusive": last,
                 "samples": len(pose["frames"]), "poseSamples": sum(bool(f["keypoints"]) for f in pose["frames"]),
                 "alignedSamples": sum(f["camera"]["state"] == "aligned" for f in pose["frames"]),
                 "baseline": compare(baseline, truth), "candidate": compare(result["events"], truth)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path, help="Full-resolution original files and annotations under <split>/")
    parser.add_argument("work", type=Path, help="Output directory for seven worker stages per window")
    parser.add_argument("entry_decoder", type=Path, help="Path to the patched hold_sequence.py")
    parser.add_argument("--legacy-decoder", action="store_true", help="Load an archived dictionary-based decoder")
    parser.add_argument("output", type=Path)
    parser.add_argument("--models", type=Path, default=ROOT / "frontend/ratpoc/assets/models")
    parser.add_argument("--jobs", type=int, default=1)
    args = parser.parse_args()
    previous = load_entry_decoder(args.entry_decoder, args.legacy_decoder)
    jobs = []
    for split, names in SPLITS.items():
        for name in names:
            annotations = args.data / split
            count = frame_count(annotations / (name + ".mp4"))
            for first in range(1500, count, 1500):
                jobs.append((annotations, name, first, min(first + 1500, count)))
    with ThreadPoolExecutor(args.jobs) as pool:
        clips = dict(pool.map(lambda job: run_window(job, args, previous), jobs))
    summary = {v: totals([clip[v] for clip in clips.values()]) for v in ("baseline", "candidate")}
    args.output.write_text(json.dumps({"summary": summary, "clips": clips}, indent=2) + "\n")
