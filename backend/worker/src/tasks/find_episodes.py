from pathlib import Path

from database.enums import Stage
from service.analysis.models import EpisodeTimeline
from tasks.artifacts import StageInputs
from tasks.settings import FindEpisodesTaskSettings
from tasks.video_stage_task import VideoStageTask


class FindEpisodesTask(VideoStageTask):
    stage = Stage.FIND_EPISODES
    inputs = (Stage.SEGMENT_HOLDS, Stage.TRACK_POSE, Stage.MATCH_CONTACTS, Stage.INFER_ROUTE)

    @property
    def _settings(self) -> FindEpisodesTaskSettings:
        return self._context.settings.find_episodes_task

    @classmethod
    def analyze(cls, source: Path, artifacts: StageInputs, models_dir: Path) -> EpisodeTimeline:
        from service.analysis.episodes import find_episodes

        return find_episodes(artifacts.wall, artifacts.pose, artifacts.contacts, artifacts.route)
