from pathlib import Path
from typing import TYPE_CHECKING

from database.enums import Stage
from tasks.settings import DetectHoldsTaskSettings
from tasks.video_stage_task import VideoStageTask

if TYPE_CHECKING:
    from service.video.models import DetectionMap
    from tasks.artifacts import StageInputs


class DetectHoldsTask(VideoStageTask):
    stage = Stage.DETECT_HOLDS
    needs_video = True

    @property
    def _settings(self) -> DetectHoldsTaskSettings:
        return self._context.settings.detect_holds_task

    @classmethod
    def analyze(cls, source: Path, artifacts: "StageInputs", models_dir: Path) -> "DetectionMap":
        from service.video.holds import detect_holds

        return detect_holds(source, models_dir)
