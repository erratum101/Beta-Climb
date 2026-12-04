"""Build the worker and run a polling loop for each analysis stage."""

import asyncio
import logging
import os
from collections.abc import Sequence
from pathlib import Path

import httpx

from app.context import AppContext
from app.service import WorkerService
from app.settings import Settings, load_settings
from database.manager import DBManager
from infrastructure.chat import ChatCompletionsClient, ChatSettings
from infrastructure.files import FileArtifactStore
from infrastructure.model_weights import ensure_weights
from infrastructure.s3 import S3ArtifactStore, S3Settings
from service.llm import ChatClient, ChatMessage, LLMError
from service.storage import ArtifactStore
from tasks.build_feedback import BuildFeedbackTask
from tasks.detect_holds import DetectHoldsTask
from tasks.find_episodes import FindEpisodesTask
from tasks.infer_route import InferRouteTask
from tasks.match_contacts import MatchContactsTask
from tasks.prepare_video import PrepareVideoTask
from tasks.segment_holds import SegmentHoldsTask
from tasks.track_pose import TrackPoseTask

STAGE_TASKS = (
    PrepareVideoTask,
    DetectHoldsTask,
    SegmentHoldsTask,
    TrackPoseTask,
    MatchContactsTask,
    InferRouteTask,
    FindEpisodesTask,
    BuildFeedbackTask,
)


class _UnavailableChat:
    """Video stages keep running when the text model is not configured."""

    def __init__(self, reason: str) -> None:
        self._reason = reason

    async def complete(self, messages: Sequence[ChatMessage]) -> str:
        raise LLMError(self._reason)


def open_chat(http: httpx.AsyncClient, chat: ChatSettings) -> ChatClient:
    try:
        return ChatCompletionsClient(http, chat)
    except LLMError as error:
        logging.getLogger(__name__).warning("text model is unavailable: %s", error)
        return _UnavailableChat(str(error))


def create_storage(settings: Settings) -> ArtifactStore:
    backend = settings.storage_backend
    if backend is None:
        backend = "s3" if settings.storage_dir is None and os.getenv("S3__BUCKET_NAME") else "file"
    if backend == "s3":
        return S3ArtifactStore(S3Settings())
    return FileArtifactStore(settings.storage_dir or Path("data/media"))


async def run_service() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    
    settings = load_settings()
    await asyncio.to_thread(ensure_weights, settings.models_dir)

    async with httpx.AsyncClient() as http:
        db = DBManager(settings.db, settings.queue)
        
        try:
            context = AppContext(
                settings=settings,
                db_manager=db,
                storage=create_storage(settings),
                llm=open_chat(http, settings.llm),
                stage_slots=asyncio.Semaphore(settings.concurrency),
            )
            stages = [stage(context) for stage in STAGE_TASKS]
            service = WorkerService(
                on_startup=[stage.start for stage in stages],
                on_shutdown=[stage.stop for stage in stages],
            )
            await service.run_forever()
        
        finally:
            await db.engine.dispose()


def main() -> None:
    asyncio.run(run_service())
