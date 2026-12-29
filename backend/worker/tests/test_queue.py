"""Queue integration tests. Set BETA_TEST_DATABASE_URL to a disposable PostgreSQL database."""

import asyncio
import json
import os
import unittest
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import psycopg
from psycopg import sql
from sqlalchemy import inspect, make_url, select

from app.main import STAGE_TASKS
from database.connection import connection_url
from database.enums import Stage
from database.manager import DBManager
from database.settings import DBSettings, QueueSettings
from database.models import AthleteProfileModel, Base, TaskModel, VideoAnalysisCommentModel, VideoModel
from service.feedback.models import PublishedFeedback
from service.outcome import AnalysisOutcome, VideoStatus


MIGRATIONS = Path(__file__).resolve().parents[2] / "migrations"
NEXT_STAGES = [stage for stage in Stage if stage != Stage.PREPARE_VIDEO]


class QueueConfigurationTests(unittest.TestCase):
    def test_every_stage_has_one_task(self):
        self.assertCountEqual([task.stage for task in STAGE_TASKS], Stage)

    def test_default_schema_and_explicit_override_match_flyway(self):
        settings = {"DB_URL": "jdbc:postgresql://localhost/test?currentSchema=driver_only&sslmode=require"}
        for override, expected in (({}, "public"), ({"DB_SCHEMA": "betaclimb"}, "betaclimb")):
            with self.subTest(schema=expected), patch.dict(os.environ, settings | override, clear=True), patch(
                "database.connection.create_async_engine"
            ) as create_engine:
                DBManager(DBSettings(), QueueSettings())
                url = create_engine.call_args.args[0]
                self.assertEqual(dict(url.query), {"sslmode": "require"})
                options = create_engine.call_args.kwargs["connect_args"]["options"].split()
                self.assertIn(f"-csearch_path={expected}", options)

    def test_public_database_requires_ssl_and_railway_internal_does_not(self):
        public = connection_url(DBSettings(url="postgresql://postgres:secret@monorail.proxy.rlwy.net:1234/railway"))
        self.assertEqual(public.query["sslmode"], "require")
        internal = connection_url(DBSettings(url="postgresql://postgres:secret@postgres.railway.internal:5432/railway"))
        self.assertNotIn("sslmode", internal.query)


@unittest.skipUnless(os.getenv("BETA_TEST_DATABASE_URL"), "set BETA_TEST_DATABASE_URL to run PostgreSQL tests")
class QueueTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        url = make_url(os.environ["BETA_TEST_DATABASE_URL"])
        schema = f"queue_test_{uuid4().hex}"
        self.conn = psycopg.connect(url.set(drivername="postgresql").render_as_string(hide_password=False),
                                    autocommit=True)
        self.addCleanup(self.conn.close)
        name = sql.Identifier(schema)
        self.conn.execute(sql.SQL("CREATE SCHEMA {}").format(name))
        self.addCleanup(self.conn.execute, sql.SQL("DROP SCHEMA {} CASCADE").format(name))
        self.conn.execute(sql.SQL("SET search_path TO {}").format(name))
        self.conn.execute("SET TIME ZONE 'UTC'")
        for migration in sorted(MIGRATIONS.glob("V*__*.sql"), key=lambda path: int(path.name[1:].split("__")[0])):
            self.conn.execute(migration.read_text())
        worker_url = url.set(drivername="postgresql+psycopg").update_query_dict({"application_name": schema})
        self.db = DBManager(DBSettings(url=worker_url.render_as_string(hide_password=False), schema_name=schema),
                            QueueSettings())
        self.application_name = schema
        self.addAsyncCleanup(self.db.engine.dispose)
        profile_id, self.video = uuid4(), uuid4()
        self.conn.execute("""
            INSERT INTO athlete_profiles (id, nickname, height_cm, weight_kg, age_years, experience, disciplines,
                                          max_grade, gender, consent_accepted)
            VALUES (%s, 'test', 170, 65, 25, 'gt1y', ARRAY['bouldering'], 'amateur', 'female', true)
        """, (profile_id,))
        self.conn.execute("""
            INSERT INTO videos (id, profile_id, url, status, created_at) VALUES (%s, %s, 'source', 'processing', now())
        """, (self.video, profile_id))
        self.conn.execute("""
            INSERT INTO tasks(id, video_id, payload, type, status, next_attempt_at, created_at, updated_at)
            VALUES (%s, %s, '{}', 'prepare_video', 'pending', now(), now(), now())
        """, (uuid4(), self.video))

    async def acquire_ready_task(self, stage=None):
        """Acquire a ready task using the inputs declared by its stage handler."""
        for handler in STAGE_TASKS:
            if stage is not None and stage != handler.stage:
                continue
            task = await self.db.acquire_task_to_process(handler.stage, handler.inputs)
            if task is not None:
                return task
        return None

    def complete_video_preparation(self, task, key="prepared.mp4", cover="cover.jpg"):
        return self.db.complete_prepare_video_task(task, key, thumbnail_key=cover, next_stages=NEXT_STAGES)

    async def test_confirmed_wall_goes_directly_to_motion_analysis(self):
        task = await self.acquire_ready_task(Stage.PREPARE_VIDEO)
        await self.db.complete_prepare_video_task(
            task, "prepared.mp4", thumbnail_key="cover.jpg", next_stages=NEXT_STAGES,
            confirmed_wall_key="confirmed.json",
        )
        self.assertIsNone(await self.acquire_ready_task(Stage.DETECT_HOLDS))
        self.assertIsNone(await self.acquire_ready_task(Stage.SEGMENT_HOLDS))
        motion = await self.acquire_ready_task(Stage.TRACK_POSE)
        self.assertIsNotNone(motion)
        artifacts = await self.db.get_video_artifact_keys(motion)
        self.assertEqual(artifacts[Stage.SEGMENT_HOLDS], "confirmed.json")

    async def test_model_registry_matches_migrated_tables(self):
        models = {mapper.local_table.name: mapper.local_table for mapper in Base.registry.mappers}

        def compare_schema(connection):
            inspector = inspect(connection)
            # The API owns the accounts table introduced by V6.
            self.assertEqual(set(models) | {"accounts"}, set(inspector.get_table_names(schema=self.application_name)))
            for name, table in models.items():
                with self.subTest(table=name):
                    columns = inspector.get_columns(name, schema=self.application_name)
                    def signature(type_, nullable, has_default):
                        return type_.compile(dialect=connection.dialect), nullable, has_default
                    self.assertEqual(
                        {c.name: signature(c.type, c.nullable, c.server_default is not None) for c in table.columns},
                        {c["name"]: signature(c["type"], c["nullable"], c["default"] is not None) for c in columns},
                    )
                    indexes = inspector.get_indexes(name, schema=self.application_name)
                    self.assertEqual(
                        {idx.name: list(idx.columns.keys()) for idx in table.indexes},
                        {idx["name"]: idx["column_names"] for idx in indexes if not idx.get("duplicates_constraint")},
                    )

        async with self.db.engine.connect() as connection:
            await connection.run_sync(compare_schema)

    async def test_claim_reads_video_input_and_waits_for_input_stages(self):
        async with self.db.session.begin() as session:
            video = await session.get(VideoModel, self.video)
            profile = await session.get(AthleteProfileModel, video.profile_id)
            video.url = "attempts/uploaded.mp4"
            video.profile_snapshot = {"experience": profile.experience, "disciplines": profile.disciplines}
        self.assertIsNone(await self.db.acquire_task_to_process(Stage.DETECT_HOLDS))
        self.assertIsNone(await self.db.acquire_task_to_process(Stage.PREPARE_VIDEO, (Stage.DETECT_HOLDS,)))
        claimed = await self.db.acquire_task_to_process(Stage.PREPARE_VIDEO)
        self.assertEqual(claimed.url, "attempts/uploaded.mp4")
        self.assertEqual(claimed.profile_snapshot, {"experience": "gt1y", "disciplines": ["bouldering"]})

    async def test_lease_expiration_fences_old_owner(self):
        first = await self.acquire_ready_task()
        self.assertEqual(first.tries, 1)
        self.assertTrue(await self.db.renew_task_lease(first))
        self.conn.execute("UPDATE tasks SET lease_until=now()-interval '1 second' WHERE id=%s", (first.id,))
        self.assertFalse(await self.db.renew_task_lease(first))
        self.assertFalse(await self.complete_video_preparation(first, "expired-artifact", "expired.jpg"))

        second = await self.acquire_ready_task()
        self.assertEqual(second.id, first.id)
        self.assertEqual(second.tries, 2)
        self.assertNotEqual(first.lease_token, second.lease_token)
        await self.db.record_task_failure(first, "expired failure", retryable=False)
        self.assertFalse(await self.complete_video_preparation(first, "stale-artifact", "stale.jpg"))
        self.assertTrue(await self.db.renew_task_lease(second))
        self.assertTrue(await self.complete_video_preparation(second, "normalized.mp4", "normalized.jpg"))
        self.assertFalse(await self.complete_video_preparation(second, "duplicate.mp4", "duplicate.jpg"))
        self.assertEqual(self.conn.execute("SELECT result_data FROM videos").fetchone()[0],
                         {"playbackKey": "normalized.mp4", "thumbnailKey": "normalized.jpg"})
        self.assertEqual(await self.db.get_video_artifact_keys(second), {"prepare_video": "normalized.mp4"})
        self.assertEqual(self.conn.execute("SELECT count(*) FROM tasks").fetchone()[0], len(Stage))

    async def test_release_returns_the_row_without_spending_an_attempt(self):
        first = await self.acquire_ready_task()
        await self.db.release_task(first)
        self.assertFalse(await self.db.renew_task_lease(first))
        second = await self.acquire_ready_task()
        self.assertEqual((second.id, second.tries), (first.id, 1))
        await self.db.release_task(first)
        self.assertTrue(await self.db.renew_task_lease(second))

    async def test_parallel_claims_dependency_join_and_single_publication(self):
        claims = await asyncio.gather(self.acquire_ready_task(), self.acquire_ready_task())
        self.assertEqual(sum(task is not None for task in claims), 1)
        root = next(task for task in claims if task is not None)
        self.assertTrue(await self.complete_video_preparation(root))

        branch_tasks = await asyncio.gather(
            self.acquire_ready_task(Stage.DETECT_HOLDS), self.acquire_ready_task(Stage.TRACK_POSE))
        branches = {task.type: task for task in branch_tasks}
        self.assertEqual(set(branches), {"detect_holds", "track_pose"})
        self.assertIsNone(await self.acquire_ready_task())
        self.assertTrue(await self.db.complete_task(branches["detect_holds"], "boxes"))
        masks = await self.acquire_ready_task()
        self.assertEqual(masks.type, "segment_holds")
        self.assertEqual(self.conn.execute("SELECT stage FROM videos").fetchone(), ("movement",))
        self.assertIsNone(await self.acquire_ready_task())
        results = await asyncio.gather(
            self.db.complete_task(masks, "masks"), self.db.complete_task(branches["track_pose"], "pose"))
        self.assertEqual(results, [True, True])
        for expected in ("match_contacts", "infer_route", "find_episodes"):
            task = await self.acquire_ready_task()
            self.assertEqual(task.type, expected)
            self.assertIsNone(await self.acquire_ready_task())
            self.assertTrue(await self.db.complete_task(task, expected))
            self.assertFalse(await self.db.complete_task(task, "duplicate"))

        last = await self.acquire_ready_task()
        self.assertEqual(last.type, "build_feedback")
        fixture = Path(__file__).parent / "fixtures" / "published_feedback.json"
        feedback = json.loads(fixture.read_text(encoding="utf-8"))
        feedback["limitations"] = []
        outcome = AnalysisOutcome.from_feedback(PublishedFeedback.model_validate(feedback))
        outcomes = await asyncio.gather(
            self.db.complete_build_feedback_task(last, "feedback-1", outcome),
            self.db.complete_build_feedback_task(last, "feedback-2", outcome),
        )
        self.assertEqual(sorted(outcomes), [False, True])
        self.assertIsNone(await self.acquire_ready_task())
        async with self.db.session() as session:
            video = await session.get(VideoModel, self.video)
            self.assertEqual((video.status, video.stage, video.duration_sec), ("ready", "done", feedback["durationSec"]))
            self.assertEqual(video.result_data, {"playbackKey": "prepared.mp4", "thumbnailKey": "cover.jpg", **feedback})
            comment = (await session.scalars(select(VideoAnalysisCommentModel))).one()
            self.assertEqual((comment.video_id, comment.profile_id, comment.comment, comment.timecode),
                             (self.video, video.profile_id, feedback["moments"][0]["action"], timedelta(seconds=3.2)))
        self.assertEqual(self.conn.execute("SELECT count(*), sum(tries) FROM tasks WHERE status='succeeded'").fetchone(),
                         (len(Stage), len(Stage)))

    async def test_retry_backoff_then_terminal_failure_cancels_other_leases(self):
        root = await self.acquire_ready_task()
        await self.complete_video_preparation(root)
        first, sibling = await asyncio.gather(
            self.acquire_ready_task(Stage.DETECT_HOLDS), self.acquire_ready_task(Stage.TRACK_POSE))
        await self.db.record_task_failure(first, "temporary")
        self.assertIsNone(await self.acquire_ready_task())
        self.conn.execute("UPDATE tasks SET next_attempt_at=now() WHERE id=%s", (first.id,))
        retry = await self.acquire_ready_task()
        self.assertEqual((retry.id, retry.tries), (first.id, 2))
        await self.db.record_task_failure(retry, "invalid input", rejected=True)
        self.assertFalse(await self.db.complete_task(sibling, "late"))
        self.assertFalse(await self.db.renew_task_lease(sibling))
        self.assertIsNone(await self.acquire_ready_task())
        self.assertEqual(self.conn.execute("SELECT status, stage FROM videos").fetchone(),
                         (VideoStatus.REJECTED, retry.type.video_stage))
        self.assertEqual(self.conn.execute("SELECT status FROM tasks WHERE id=%s", (sibling.id,)).fetchone(),
                         ("cancelled",))

    async def test_concurrent_terminal_failures_do_not_deadlock(self):
        root = await self.acquire_ready_task()
        await self.complete_video_preparation(root)
        first, second = await asyncio.gather(
            self.acquire_ready_task(Stage.DETECT_HOLDS), self.acquire_ready_task(Stage.TRACK_POSE))
        # Release both publishers together after they reach the video's row lock.
        with self.conn.transaction():
            self.conn.execute("SELECT id FROM videos WHERE id=%s FOR UPDATE", (self.video,))
            failures = [asyncio.create_task(self.db.record_task_failure(task, "unavailable", retryable=False))
                        for task in (first, second)]
            async with asyncio.timeout(5):
                while self.conn.execute("""
                    SELECT count(*) FROM pg_stat_activity
                    WHERE application_name=%s AND wait_event_type='Lock'
                """, (self.application_name,)).fetchone()[0] < 2:
                    self.conn.execute("SELECT pg_stat_clear_snapshot()")
                    await asyncio.sleep(0.01)
        await asyncio.gather(*failures)
        self.assertIsNone(await self.acquire_ready_task())
        failed_type = self.conn.execute("SELECT type FROM tasks WHERE status='failed'").fetchone()[0]
        self.assertEqual(self.conn.execute("SELECT status, stage FROM videos").fetchone(),
                         (VideoStatus.FAILED, Stage(failed_type).video_stage))
        self.assertEqual(self.conn.execute("SELECT count(*) FROM tasks WHERE status='running'").fetchone(), (0,))
