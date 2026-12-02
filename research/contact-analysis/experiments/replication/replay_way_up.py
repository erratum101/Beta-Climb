"""Compare saved worker contacts with the current decoder on identical wall and pose inputs."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from score import ROOT, SPLITS, compare, reference, totals

sys.path.insert(0, str(ROOT / "backend/worker/src"))
from service.analysis.contacts import match_contacts
from service.video.models import PoseTrack, WallMap


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def decode_events(wall, pose):
    track = match_contacts(WallMap.model_validate(wall), PoseTrack.model_validate(pose))
    return [event.model_dump(mode="json", by_alias=True, exclude_unset=True) for event in track.events]


def replay(data, artifacts):
    clips = {}
    for split, names in SPLITS.items():
        for name in names:
            work = artifacts / split / name
            inputs = {stage: work / f"{stage}.json" for stage in ("segment_holds", "track_pose", "match_contacts")}
            annotations = data / split
            wall, pose, saved = [json.loads(path.read_text()) for path in inputs.values()]
            truth = reference(annotations, name, {"wall": wall})
            scores = {"baseline": compare(saved["events"], truth),
                      "candidate": compare(decode_events(wall, pose), truth)}
            inputs.update({suffix: annotations / f"{name}_{suffix}" for suffix in ("holdUsage.csv", "routeAnnotation.json")})
            clips[name] = {"split": split, "sha256": {key: digest(path) for key, path in inputs.items()}, **scores}

    groups = {split: names for split, names in SPLITS.items()}
    groups["test_and_extra"] = SPLITS["test"] + SPLITS["extra"]
    groups["all"] = list(clips)
    summary = {
        group: {version: totals([clips[name][version] for name in names]) for version in ("baseline", "candidate")}
        for group, names in groups.items()
    }
    return {"source": "https://zenodo.org/records/15196867",
            "baseline": "Saved MatchContactsTask events of the previous working tree. Camera assessed at each 10 Hz pose sample.",
            "candidate": "Replayed current match_contacts on the identical cached wall and pose.",
            "metric": "One-to-one same limb and hold, box IoU >= 0.30, temporal IoU >= 0.50. Micro-averaged event counts.",
            "decoderSha256": digest(ROOT / "backend/worker/src/service/analysis/hold_sequence.py"),
            "summary": summary, "clips": clips}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path, help="Annotations arranged as <split>/<clip>_{holdUsage.csv,routeAnnotation.json}")
    parser.add_argument("artifacts", type=Path, help="Baseline worker artifacts in <split>/<clip> as produced by benchmark.py")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    report = replay(args.data, args.artifacts)
    args.output.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(json.dumps(report["summary"]["test_and_extra"], indent=2))
