import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from pydantic import ValidationError

from database.enums import Stage
from tasks.artifacts import StageInputs, save_analysis


class ArtifactTests(unittest.TestCase):
    def test_legacy_wall_round_trip_preserves_geometry_and_absent_fields(self):
        legacy = {
            "video": {"width": 320, "height": 240},
            "holds": [
                {
                    "id": "h1",
                    "bbox": [0.1, 0.2, 0.3, 0.4],
                    "polygon": [[0.1, 0.2], [0.3, 0.4], [0.1, 0.4]],
                },
                {"id": "h2", "polygon": [[0.2, 0.4], [0.6, 0.5], [0.5, 0.8]]},
            ],
        }
        with TemporaryDirectory() as directory:
            path = Path(directory) / "wall.json"
            path.write_text(json.dumps(legacy))
            wall = StageInputs({Stage.SEGMENT_HOLDS: path}).wall
            self.assertEqual(wall.holds[0].bbox_normalized, (0.1, 0.2, 0.3, 0.4))
            self.assertIsNone(wall.holds[1].bbox_normalized)

            save_analysis(path, wall)
            self.assertEqual(json.loads(path.read_bytes()), {"schemaVersion": 1, **legacy})

    def test_stage_rejects_an_unknown_artifact_version_on_read(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "contacts.json"
            path.write_text('{"schemaVersion": 2, "frames": [], "events": []}')
            with self.assertRaises(ValidationError) as error:
                StageInputs({Stage.MATCH_CONTACTS: path}).contacts
            self.assertEqual(error.exception.errors()[0]["loc"], ("schemaVersion",))

    def test_pose_frame_requires_one_landmark_layout_for_all_33_points(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "pose.json"
            pose = {
                "video": {"width": 320, "height": 240, "durationSec": 1},
                "sampleFps": 10,
                "frames": [{
                    "t": 0,
                    "camera": {"state": "aligned"},
                    "keypoints": [[0.2, 0.3, 1, 1]] * 32 + [[0.2, 0.3, 1]],
                }],
            }
            path.write_text(json.dumps(pose))
            with self.assertRaises(ValidationError) as error:
                StageInputs({Stage.TRACK_POSE: path}).pose
            self.assertEqual(error.exception.errors()[0]["loc"][:3], ("frames", 0, "keypoints"))
