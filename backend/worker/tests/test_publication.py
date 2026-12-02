import asyncio
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import ANY, AsyncMock, Mock, call, patch
from uuid import uuid4

from pydantic import SecretStr

from app.context import AppContext
from app.settings import Settings
from database.enums import Stage
from database.manager import DBManager
from database.schemas import Task
from infrastructure.chat import ChatSettings
from infrastructure.files import FileArtifactStore
from infrastructure.s3 import S3ArtifactStore, S3Settings
from service.storage import ArtifactStore
from tasks.match_contacts import MatchContactsTask
from tasks.prepare_video import PrepareVideoTask
from tasks.stage_task import StageRun
from tasks.video_stage_task import RejectedVideo


def make_context() -> AppContext:
    db = AsyncMock(spec=DBManager)
    settings = Settings(
        s3=S3Settings(bucket_name="test", endpoint_url="http://localhost", region_name="test",
                      access_key=SecretStr("test-access"), secret_key=SecretStr("test-secret")),
        llm=ChatSettings(oauth_token=SecretStr("test-token")),
    )
    return AppContext(settings=settings, db_manager=db, storage=Mock(spec=ArtifactStore), llm=Mock(),
                      stage_slots=asyncio.Semaphore(1))


def make_task(stage: Stage, tries: int = 1) -> Task:
    return Task(uuid4(), uuid4(), stage, uuid4(), tries, "source", {})


class PublicationTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.context = make_context()
        self.db, self.storage = self.context.db_manager, self.context.storage
        self.stage = PrepareVideoTask(self.context)
        self.task = make_task(Stage.PREPARE_VIDEO)
        self.run = StageRun(self.task, Path("."), {}, {}, Path("result.mp4"))
        prefix = f"betaclimb/{self.task.video_id}/runs/{self.task.lease_token}"
        self.video, self.cover = f"{prefix}/prepare_video.mp4", f"{prefix}/thumbnail.jpg"

    def test_api_can_read_worker_file_and_content_type_from_shared_volume(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            storage = FileArtifactStore(root / "media")
            source = root / "frame.jpg"
            source.write_bytes(b"jpeg")
            storage.upload(source, self.cover)
            target = storage.root / self.cover
            type_file = target.with_name(target.name + ".type")
            self.assertEqual(type_file.read_text(), "image/jpeg")
            storage.download(self.cover, root / "download")
            self.assertEqual((root / "download").read_bytes(), b"jpeg")
            storage.delete(self.cover)
            self.assertFalse(target.exists())
            self.assertFalse(type_file.exists())

    async def test_lease_loss_discards_both_objects_from_this_attempt(self):
        self.db.complete_prepare_video_task.return_value = False
        await self.stage._publish(self.run)
        self.assertEqual(self.storage.upload.call_args_list,
                         [call(Path("result.mp4"), self.video), call(Path("result.jpg"), self.cover)])
        self.db.complete_prepare_video_task.assert_awaited_once_with(
            self.task, self.video, thumbnail_key=self.cover,
            next_stages=[stage for stage in Stage if stage != Stage.PREPARE_VIDEO])
        self.assertEqual(self.storage.delete.call_args_list, [call(self.video), call(self.cover)])

    async def test_failed_cover_upload_discards_unpublished_objects(self):
        self.storage.upload.side_effect = [None, OSError("upload interrupted")]
        with self.assertRaises(OSError):
            await self.stage._publish(self.run)
        self.db.complete_prepare_video_task.assert_not_awaited()
        self.assertEqual(self.storage.delete.call_args_list, [call(self.video), call(self.cover)])

    def test_thumbnail_upload_sets_jpeg_content_type(self):
        settings = S3Settings(bucket_name="test-bucket", endpoint_url="https://s3.example.test",
                              region_name="test-region", access_key=SecretStr("mock-access"),
                              secret_key=SecretStr("mock-secret"))
        with patch("infrastructure.s3.boto3.client") as create_client:
            storage = S3ArtifactStore(settings)
        create_client.assert_called_once_with(
            "s3", endpoint_url="https://s3.example.test", region_name="test-region",
            aws_access_key_id="mock-access", aws_secret_access_key="mock-secret", config=ANY)
        storage.upload(Path("result.jpg"), self.cover)
        create_client.return_value.upload_file.assert_called_once_with(
            "result.jpg", "test-bucket", self.cover, ExtraArgs={"ContentType": "image/jpeg"})


class StageTaskTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.context = make_context()
        self.db, self.storage = self.context.db_manager, self.context.storage
        self.stage = MatchContactsTask(self.context)
        self.task = make_task(Stage.MATCH_CONTACTS)
        self.db.acquire_task_to_process.return_value = self.task
        self.db.get_video_artifact_keys.return_value = {"segment_holds": "masks-key", "track_pose": "pose-key"}
        self.db.complete_task.return_value = True
        self.result = f"betaclimb/{self.task.video_id}/runs/{self.task.lease_token}/match_contacts.json"

    async def test_iteration_claims_own_stage_downloads_inputs_and_publishes(self):
        async def run_stage(run):
            self.assertEqual(set(run.inputs), {Stage.SEGMENT_HOLDS, Stage.TRACK_POSE})
            run.output.write_text("{}")

        self.stage._run_stage = run_stage
        self.assertEqual(await self.stage.run_iteration(), (True, True))
        self.db.acquire_task_to_process.assert_awaited_once_with(
            Stage.MATCH_CONTACTS, (Stage.SEGMENT_HOLDS, Stage.TRACK_POSE))
        self.assertEqual([args.args[0] for args in self.storage.download.call_args_list], ["masks-key", "pose-key"])
        self.assertEqual(self.storage.upload.call_args.args[1], self.result)
        self.db.complete_task.assert_awaited_once_with(self.task, self.result)
        self.db.record_task_failure.assert_not_awaited()

    async def test_empty_or_unavailable_queue_ends_the_run_until_next_period(self):
        self.db.acquire_task_to_process.return_value = None
        self.assertEqual(await self.stage.run_iteration(), (False, True))
        self.db.acquire_task_to_process.side_effect = ConnectionError("down")
        self.assertEqual(await self.stage.run_iteration(), (False, False))

    async def test_errors_are_recorded_by_kind(self):
        for error, expected in ((RejectedVideo("too dark"), call(self.task, "too dark", rejected=True)),
                                (RuntimeError("boom"), call(self.task, "Не удалось обработать этот этап."))):
            with self.subTest(error=type(error).__name__):
                self.db.record_task_failure.reset_mock()
                self.stage._run_stage = AsyncMock(side_effect=error)
                self.assertEqual(await self.stage.run_iteration(), (True, False))
                self.assertEqual(self.db.record_task_failure.await_args_list, [expected])
        self.db.complete_task.assert_not_awaited()

    async def test_exhausted_attempts_fail_without_running_stage(self):
        self.db.acquire_task_to_process.return_value = make_task(Stage.MATCH_CONTACTS, tries=4)
        self.stage._run_stage = AsyncMock()
        self.assertEqual(await self.stage.run_iteration(), (True, False))
        self.stage._run_stage.assert_not_awaited()
        self.assertFalse(self.db.record_task_failure.await_args.kwargs["retryable"])

    async def test_stop_releases_the_row_in_flight(self):
        started = asyncio.Event()

        async def run_stage(run):
            started.set()
            await asyncio.sleep(999)

        self.stage._run_stage = run_stage
        await self.stage.start()
        await started.wait()
        await self.stage.stop()
        self.db.release_task.assert_awaited_once_with(self.task)
        self.db.record_task_failure.assert_not_awaited()
