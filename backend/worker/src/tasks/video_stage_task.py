"""Stages whose body runs in an isolated process."""

import asyncio
import json
import logging
import sys
from abc import ABC, abstractmethod
from pathlib import Path
from typing import ClassVar

from database.enums import Stage
from database.schemas import Task
from service.models import VersionedArtifact
from tasks.artifacts import StageInputs, save_analysis
from tasks.settings import VideoStageTaskSettings
from tasks.stage_task import StageRun, StageTask


logger = logging.getLogger(__name__)


class RejectedVideo(Exception):
    pass


class VideoStageTask(StageTask, ABC):
    needs_video: ClassVar[bool] = False  # download the video before the stage runs

    @property
    @abstractmethod
    def _settings(self) -> VideoStageTaskSettings:
        raise NotImplementedError

    @classmethod
    def run(cls, source: Path, inputs: dict[str, Path], output: Path, models_dir: Path) -> None:
        """Body of the stage. tasks.video_process calls it in the isolated process, without the worker's context."""
        artifacts = StageInputs({Stage(stage): path for stage, path in inputs.items()})
        save_analysis(output, cls.analyze(source, artifacts, models_dir))

    @classmethod
    def analyze(cls, source: Path, artifacts: StageInputs, models_dir: Path) -> VersionedArtifact:
        """Compute the stage result in the child process, where vision libraries are loaded."""
        raise NotImplementedError

    def _video_key(self, run: StageRun) -> str:
        return run.artifacts[Stage.PREPARE_VIDEO]

    async def _run_stage(self, run: StageRun) -> None:
        source = run.folder / "source.mp4"
        if self.needs_video:
            await asyncio.to_thread(self._context.storage.download, self._video_key(run), source)
            route = (run.task.result_data or {}).get("confirmedRoute")
            if route:
                (run.folder / "confirmed-route.json").write_text(json.dumps(route), encoding="utf-8")

        # Native inference can block or terminate the interpreter. Isolate it from polling and lease renewal.
        error_log = run.folder / "stage.log"
        log = error_log.open("wb")
        try:
            process = await asyncio.create_subprocess_exec(
                sys.executable,
                "-m",
                "tasks.video_process",
                type(self).__module__,
                type(self).__name__,
                str(source),
                str(run.output),
                str(self._context.settings.models_dir),
                json.dumps({stage: str(path) for stage, path in run.inputs.items()}),
                stderr=log,
            )
            try:
                async with asyncio.timeout(self._settings.timeout):
                    code = await process.wait()
            finally:
                if process.returncode is None:
                    process.kill()
                    await process.wait()
        finally:
            log.close()
        if code == 2:
            # The subprocess writes only a user-facing reason for a supported rejection here.
            raise RejectedVideo(run.output.with_suffix(".reason").read_text())
        if code != 0:
            detail = error_log.read_text(errors="replace")[-1500:] if error_log.is_file() else ""
            logger.error("stage=%s video=%s exit=%s %s", self.stage, run.task.video_id, code, detail)
            raise RuntimeError("video stage failed")

    async def _handle_error(self, task: Task, error: Exception) -> None:
        if isinstance(error, RejectedVideo):
            await self._context.db_manager.record_task_failure(task, str(error), rejected=True)
            return
        await super()._handle_error(task, error)
