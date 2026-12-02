from pathlib import Path
from typing import TYPE_CHECKING

from database.enums import Stage
from tasks.settings import SegmentHoldsTaskSettings
from tasks.video_stage_task import VideoStageTask

if TYPE_CHECKING:
    from service.video.models import WallMap
    from tasks.artifacts import StageInputs


class SegmentHoldsTask(VideoStageTask):
    stage = Stage.SEGMENT_HOLDS
    needs_video = True
    inputs = (Stage.DETECT_HOLDS,)

    @property
    def _settings(self) -> SegmentHoldsTaskSettings:
        return self._context.settings.segment_holds_task

    @classmethod
    def analyze(cls, source: Path, artifacts: "StageInputs", models_dir: Path) -> "WallMap":
        from service.video.holds import segment_holds

        return segment_holds(source, artifacts.detections, models_dir)
