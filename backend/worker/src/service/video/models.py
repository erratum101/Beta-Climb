"""Геометрия зацепок и данные измерений на этапах построения карты стены и отслеживания позы"""

from enum import StrEnum
from itertools import pairwise
from typing import Annotated, NamedTuple

from pydantic import (
    Field,
    NonNegativeFloat,
    NonNegativeInt,
    PositiveFloat,
    PositiveInt,
    field_validator,
)

from service.models import ArtifactModel, VersionedArtifact


HOLD_COLORS = ("red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink")

type BoundingBox = tuple[float, float, float, float]  # левая, верхняя, правая и нижняя границы
type NormalizedPoint = tuple[float, float]
type Confidence = Annotated[float, Field(ge=0, le=1)]


class VideoInfo(ArtifactModel):
    width: PositiveInt
    height: PositiveInt
    fps: PositiveFloat | None = None
    frame_count: PositiveInt | None = None
    duration_sec: NonNegativeFloat | None = None


class TimedVideoInfo(VideoInfo):
    duration_sec: NonNegativeFloat


class DecodedVideoInfo(TimedVideoInfo):
    """Параметры видео, считанные из нормализованного файла MP4"""

    fps: PositiveFloat
    frame_count: PositiveInt


class DetectedHold(ArtifactModel):
    bbox_px: BoundingBox = Field(alias="bbox")
    confidence: Confidence
    frame: NonNegativeInt


class DetectionMap(VersionedArtifact):
    video: VideoInfo
    detections: list[DetectedHold]
    background_frames: list[NonNegativeInt] = Field(default_factory=list)


class SegmentedHold(ArtifactModel):
    id: str
    x: float | None = None
    y: float | None = None
    bbox_normalized: BoundingBox | None = Field(default=None, alias="bbox")
    polygon: list[NormalizedPoint] = Field(default_factory=list)
    color: str = "unknown"
    color_agreement: Confidence | None = None
    confidence: Confidence | None = None


class WallMap(VersionedArtifact):
    video: VideoInfo
    holds: list[SegmentedHold]
    confirmed: bool = False

    @field_validator("holds")
    @classmethod
    def unique_hold_ids(cls, holds: list[SegmentedHold]) -> list[SegmentedHold]:
        if len({hold.id for hold in holds}) != len(holds):
            raise ValueError("Each hold in a wall map must have a distinct ID")
        return holds


class CameraState(StrEnum):
    ALIGNED = "aligned"
    SHIFTED = "shifted"
    UNVERIFIED = "unverified"


class CameraAssessment(ArtifactModel):
    state: CameraState
    displacement_ratio: NonNegativeFloat | None = None


class NormalizedLandmark(NamedTuple):
    x: float
    y: float
    visibility: Confidence
    presence: Confidence


class LandmarkWithoutPresence(NamedTuple):
    """Три измерения для каждой точки позы в старых записях"""

    x: float
    y: float
    visibility: Confidence


type FrameLandmarks = list[NormalizedLandmark] | list[LandmarkWithoutPresence]


class PoseFrame(ArtifactModel):
    t: NonNegativeFloat  # время в секундах от начала нормализованного видео
    keypoints: FrameLandmarks
    camera: CameraAssessment

    @field_validator("keypoints")
    @classmethod
    def whole_pose_or_empty(cls, keypoints: FrameLandmarks) -> FrameLandmarks:
        if len(keypoints) not in (0, 33):
            raise ValueError("A detected pose has 33 landmarks")
        return keypoints


class PoseTrack(VersionedArtifact):
    video: TimedVideoInfo
    sample_fps: PositiveFloat
    frames: list[PoseFrame]

    @field_validator("frames")
    @classmethod
    def chronological_frames(cls, frames: list[PoseFrame]) -> list[PoseFrame]:
        if any(previous.t >= current.t for previous, current in pairwise(frames)):
            raise ValueError("Pose frames must have strictly increasing timestamps")
        return frames
