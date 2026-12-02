from pathlib import Path

from database.enums import Stage
from service.analysis.models import RouteResult
from tasks.artifacts import StageInputs
from tasks.settings import InferRouteTaskSettings
from tasks.video_stage_task import VideoStageTask


class InferRouteTask(VideoStageTask):
    stage = Stage.INFER_ROUTE
    inputs = (Stage.SEGMENT_HOLDS, Stage.MATCH_CONTACTS)

    @property
    def _settings(self) -> InferRouteTaskSettings:
        return self._context.settings.infer_route_task

    @classmethod
    def analyze(cls, source: Path, artifacts: StageInputs, models_dir: Path) -> RouteResult:
        from service.analysis.route import infer_route

        return infer_route(artifacts.wall, artifacts.contacts)
