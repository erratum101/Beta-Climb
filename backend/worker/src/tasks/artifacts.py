"""Local files that stages exchange through object storage."""

import os
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from tempfile import NamedTemporaryFile

from database.enums import Stage
from service.analysis.models import ContactTrack, EpisodeTimeline, RouteResult
from service.models import VersionedArtifact
from service.video.media import prepare_video
from service.video.models import DetectionMap, PoseTrack, WallMap


@dataclass(frozen=True)
class StageInputs:
    paths: dict[Stage, Path]

    @property
    def detections(self) -> DetectionMap:
        return DetectionMap.model_validate_json(self.paths[Stage.DETECT_HOLDS].read_bytes())

    @property
    def wall(self) -> WallMap:
        return WallMap.model_validate_json(self.paths[Stage.SEGMENT_HOLDS].read_bytes())

    @property
    def pose(self) -> PoseTrack:
        return PoseTrack.model_validate_json(self.paths[Stage.TRACK_POSE].read_bytes())

    @property
    def contacts(self) -> ContactTrack:
        return ContactTrack.model_validate_json(self.paths[Stage.MATCH_CONTACTS].read_bytes())

    @property
    def route(self) -> RouteResult:
        return RouteResult.model_validate_json(self.paths[Stage.INFER_ROUTE].read_bytes())

    @property
    def timeline(self) -> EpisodeTimeline:
        return EpisodeTimeline.model_validate_json(self.paths[Stage.FIND_EPISODES].read_bytes())


@contextmanager
def _replacing(output: Path) -> Iterator[Path]:
    """Yield a temporary sibling that replaces output only when the block succeeds."""
    output.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=output.parent, suffix=output.suffix, delete=False) as file:
        temp = Path(file.name)
    try:
        yield temp
        os.replace(temp, output)
    finally:
        temp.unlink(missing_ok=True)


def save_prepared_video(
    source: Path,
    output: Path,
    *,
    start_sec: float = 0.0,
    end_sec: float | None = None,
    preview: bool = False,
) -> None:
    """Write a normalized MP4 and its JPEG cover next to it."""
    with _replacing(output) as temp:
        thumbnail = temp.with_suffix(".jpg")
        try:
            prepare_video(source, temp, thumbnail, start_sec=start_sec, end_sec=end_sec, preview=preview)
            os.replace(thumbnail, output.with_suffix(".jpg"))
        finally:
            thumbnail.unlink(missing_ok=True)


def save_analysis(output: Path, artifact: VersionedArtifact) -> None:
    # Include the version on freshly written files while preserving absent legacy fields.
    versioned = artifact.model_copy(update={"schema_version": artifact.schema_version})
    with _replacing(output) as temp:
        temp.write_text(
            versioned.model_dump_json(by_alias=True, exclude_unset=True),
            encoding="utf-8",
        )
