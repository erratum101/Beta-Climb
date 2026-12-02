from pathlib import Path

from database.enums import Stage
from service.analysis.models import ContactTrack
from tasks.artifacts import StageInputs
from tasks.settings import MatchContactsTaskSettings
from tasks.video_stage_task import VideoStageTask


class MatchContactsTask(VideoStageTask):
    stage = Stage.MATCH_CONTACTS
    inputs = (Stage.SEGMENT_HOLDS, Stage.TRACK_POSE)

    @property
    def _settings(self) -> MatchContactsTaskSettings:
        return self._context.settings.match_contacts_task

    @classmethod
    def analyze(cls, source: Path, artifacts: StageInputs, models_dir: Path) -> ContactTrack:
        from service.analysis.contacts import match_contacts

        return match_contacts(artifacts.wall, artifacts.pose)
