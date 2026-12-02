"""Measure the value of giving the decoder a route colour or the confirmed route holds."""
import argparse
import json
from pathlib import Path
from unittest.mock import patch

import numpy as np

from replay_way_up import SPLITS, compare, reference, totals
from service.analysis import hold_sequence
from service.video.models import PoseTrack, WallMap


def score_clip(annotations, name, work):
    wall_data = json.loads((work / "segment_holds.json").read_bytes())
    truth = reference(annotations, name, {"wall": wall_data})
    wall = WallMap.model_validate(wall_data)
    pose = PoseTrack.model_validate_json((work / "track_pose.json").read_bytes())
    holds = wall.holds
    colour = name.split("_")[1]

    def score_map(selected_wall):
        events = hold_sequence.contacts(selected_wall, pose).events if selected_wall.holds else []
        return compare([event.model_dump(mode="json", by_alias=True, exclude_unset=True) for event in events], truth)

    scores = {"automatic": score_map(wall)}
    # Same rewards as the automatic colour prior when a dominant colour is established.
    bonus = np.array([1.8 if h.color == colour else (-.5 if h.color == "unknown" else -1.6)
                      for h in holds])
    with patch.object(hold_sequence, "color_prior", return_value=bonus):
        scores["givenColour"] = score_map(wall)
    # Keep the worker's original detections, shape, confidence and IDs. This condition
    # uses route membership from the annotated map, but no limb labels or event times.
    selected = [h for h in holds if h.id in truth[0]]
    for label, prior in (("filteredMapNoPreference", 0.0), ("confirmedMembership", 1.8)):
        # The null state still competes with a hold. For explicitly confirmed members,
        # keep the same contact-vs-null bonus a known route colour ordinarily receives.
        with patch.object(hold_sequence, "color_prior", return_value=np.full(len(selected), prior)):
            scores[label] = score_map(wall.model_copy(update={"holds": selected}))
    return scores


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path, help="Benchmark annotations grouped by split")
    parser.add_argument("artifacts", type=Path, help="Current worker wall and pose files grouped by split")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    clips = {name: score_clip(args.data / split, name, args.artifacts / split / name)
             for split in ("test", "extra") for name in SPLITS[split]}
    summary = {mode: totals([row[mode] for row in clips.values()]) for mode in next(iter(clips.values()))}
    args.output.write_text(json.dumps({"summary": summary, "clips": clips}, indent=2) + "\n")
