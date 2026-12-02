"""Build the worker and run a polling loop for each analysis stage."""

import asyncio
import logging

import httpx

from app.context import AppContext
from app.service import WorkerService
from app.settings import load_settings
from database.manager import DBManager
from infrastructure.eliza import ElizaChatClient
from infrastructure.s3 import S3ArtifactStore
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


async def run_service() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    
    settings = load_settings()

    async with httpx.AsyncClient() as http:
        db = DBManager(settings.db, settings.queue)
        
        try:
            context = AppContext(
                settings=settings,
                db_manager=db,
                storage=S3ArtifactStore(settings.s3),
                llm=ElizaChatClient(http, settings.llm),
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
