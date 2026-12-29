import json
from pathlib import Path

from database.enums import Stage
from service.video.media import capture, clip_window, read_frame, video_info, write_thumbnail
from service.video.models import SegmentedHold, WallMap
from tasks.artifacts import save_analysis, save_prepared_video
from tasks.settings import PrepareVideoTaskSettings
from tasks.stage_task import StageRun
from tasks.video_stage_task import VideoStageTask


class PrepareVideoTask(VideoStageTask):
    """Normalizes the upload and opens the rest of the run: the API only enqueues this stage."""

    stage = Stage.PREPARE_VIDEO
    needs_video = True
    output_suffix = ".mp4"

    @property
    def _settings(self) -> PrepareVideoTaskSettings:
        return self._context.settings.prepare_video_task

    @classmethod
    def run(cls, source: Path, inputs: dict[str, Path], output: Path, models_dir: Path) -> None:
        window = _window_beside(source)
        save_prepared_video(
            source,
            output,
            start_sec=window[0] if window else 0.0,
            end_sec=window[1] if window else None,
            preview=source.with_name("draft").exists(),
        )
        selection = source.with_name("confirmed-route.json")
        if selection.is_file():
            route = json.loads(selection.read_text(encoding="utf-8"))
            with capture(output) as cap:
                info = video_info(cap)
                # The normalizer already saved frame zero. Older reviews may use a later frame.
                if route["frameSec"] > 0:
                    index = min(round(route["frameSec"] * info.fps), info.frame_count - 1)
                    write_thumbnail(read_frame(cap, index), output.with_suffix(".jpg"))
            holds = []
            for item in route["holds"]:
                left, top, right, bottom = item["bbox"]
                holds.append(SegmentedHold(
                    id=item["id"], color=item["color"], bbox_normalized=item["bbox"],
                    x=(left + right) / 2, y=(top + bottom) / 2,
                    polygon=item.get("polygon") or [(left, top), (right, top), (right, bottom), (left, bottom)],
                ))
            save_analysis(output.with_suffix(".json"), WallMap(video=info, holds=holds, confirmed=True))

    async def _run_stage(self, run: StageRun) -> None:
        if (run.task.result_data or {}).get("draft"):
            (run.folder / "draft").touch()
        window = clip_window(run.task.result_data)
        if window:
            (run.folder / "trim.json").write_text(
                json.dumps({"start": window[0], "end": window[1]}),
                encoding="utf-8",
            )
        await super()._run_stage(run)

    def _video_key(self, run: StageRun) -> str:
        # Use the same timeline and orientation the climber reviewed.
        return (run.task.result_data or {}).get("playbackKey") or run.task.url

    def _files(self, run: StageRun) -> dict[str, Path]:
        files = {**super()._files(run), self._key(run.task, "thumbnail.jpg"): run.output.with_suffix(".jpg")}
        if (run.task.result_data or {}).get("confirmedRoute"):
            files[self._key(run.task, "wall.json")] = run.output.with_suffix(".json")
        return files

    async def _finish(self, run: StageRun) -> bool:
        data = run.task.result_data or {}
        completed = await self._context.db_manager.complete_prepare_video_task(
            run.task,
            self._result_key(run.task),
            thumbnail_key=self._key(run.task, "thumbnail.jpg"),
            next_stages=[] if data.get("draft") else [stage for stage in Stage if stage != self.stage],
            confirmed_wall_key=self._key(run.task, "wall.json") if (run.task.result_data or {}).get("confirmedRoute") else None,
        )
        if completed and data.get("playbackKey"):
            # Only discard the superseded draft once the final clip is published.
            await self._discard({data[key]: run.output for key in ("playbackKey", "thumbnailKey") if data.get(key)})
        return completed


def _window_beside(source: Path) -> tuple[float, float] | None:
    path = source.with_name("trim.json")
    if not path.is_file():
        return None
    try:
        return clip_window(json.loads(path.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        return None
