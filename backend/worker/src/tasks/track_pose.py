from pathlib import Path
from typing import TYPE_CHECKING

from database.enums import Stage
from tasks.settings import TrackPoseTaskSettings
from tasks.video_stage_task import VideoStageTask

if TYPE_CHECKING:
    from service.video.models import PoseTrack
    from tasks.artifacts import StageInputs


class TrackPoseTask(VideoStageTask):
    stage = Stage.TRACK_POSE
    needs_video = True

    @property
    def _settings(self) -> TrackPoseTaskSettings:
        return self._context.settings.track_pose_task

    @classmethod
    def analyze(cls, source: Path, artifacts: "StageInputs", models_dir: Path) -> "PoseTrack":
        from service.video.pose import track_pose

        return track_pose(source, models_dir)
