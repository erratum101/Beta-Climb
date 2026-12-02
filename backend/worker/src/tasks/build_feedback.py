import logging

from database.enums import Stage
from database.schemas import Task
from service.feedback.generation import build_feedback
from service.feedback.models import PublishedFeedback
from service.llm import LLMError
from service.outcome import AnalysisOutcome
from tasks.artifacts import StageInputs
from tasks.settings import BuildFeedbackTaskSettings
from tasks.stage_task import StageRun, StageTask

logger = logging.getLogger(__name__)


class BuildFeedbackTask(StageTask):
    """Asks the model for advice on the observed episodes and publishes the analysis of the video."""

    stage = Stage.BUILD_FEEDBACK
    inputs = (Stage.FIND_EPISODES,)

    @property
    def _settings(self) -> BuildFeedbackTaskSettings:
        return self._context.settings.build_feedback_task

    async def _run_stage(self, run: StageRun) -> None:
        timeline = StageInputs(run.inputs).timeline
        feedback = await build_feedback(timeline, run.task.profile_snapshot, self._context.llm)
        run.output.write_text(
            feedback.model_dump_json(by_alias=True, exclude_unset=True),
            encoding="utf-8",
        )

    async def _finish(self, run: StageRun) -> bool:
        feedback = PublishedFeedback.model_validate_json(run.output.read_bytes())
        outcome = AnalysisOutcome.from_feedback(feedback)
        return await self._context.db_manager.complete_build_feedback_task(
            run.task,
            self._result_key(run.task),
            outcome,
        )

    async def _handle_error(self, task: Task, error: Exception) -> None:
        if isinstance(error, LLMError):
            logger.warning("stage=%s video=%s error=%s", task.type, task.video_id, error)
            await self._context.db_manager.record_task_failure(
                task,
                "Не удалось получить разбор от модели.",
                retryable=error.retryable,
            )
            return
        await super()._handle_error(task, error)
