"""Модели для сохранения результатов поиска контактов, определения трассы и анализа эпизодов"""

from dataclasses import dataclass
from itertools import pairwise
from typing import Annotated, Literal, Self

from pydantic import Field, model_validator

from service.models import ArtifactModel, VersionedArtifact
from service.video.models import CameraState, SegmentedHold, VideoInfo


type Limb = Literal["leftHand", "rightHand", "leftFoot", "rightFoot"]
type LimbState = Literal["unknown", "mapUnavailable", "moving", "noCandidate", "ambiguous", "candidate"]
type Joint = Literal["leftElbow", "rightElbow", "leftKnee", "rightKnee"]

LIMB_LANDMARKS: dict[Limb, tuple[int, ...]] = {
    "leftHand": (15, 19),
    "rightHand": (16, 20),
    "leftFoot": (31,),
    "rightFoot": (32,),
}


def landmark_in_frame(point: tuple[float, ...]) -> bool:
    return all(0 <= value <= 1 for value in point[:2])


def landmark_visible(point: tuple[float, ...]) -> bool:
    return min(point[2:]) >= 0.5 and landmark_in_frame(point)


class LimbObservation(ArtifactModel):
    state: LimbState
    hold_id: str | None = None
    distance_px: float | None = Field(default=None, ge=0)
    low_visibility: bool | None = None

    @model_validator(mode="after")
    def check_candidate(self) -> Self:
        if (self.state == "candidate") != (self.hold_id is not None):
            raise ValueError("Only a contact candidate has a hold ID")
        return self


class ContactFrame(ArtifactModel):
    t: float = Field(ge=0)
    limbs: dict[Limb, LimbObservation]

    @model_validator(mode="after")
    def check_limbs(self) -> Self:
        if self.limbs.keys() != LIMB_LANDMARKS.keys():
            raise ValueError("A contact frame must report each hand and foot")
        return self


class ColorEvidence(ArtifactModel):
    observed_by_half: tuple[int, int]
    expected_by_half: tuple[float, float]
    adjusted_null_tail: float = Field(ge=0, le=1)
    passes: bool


class RouteResult(VersionedArtifact):
    status: Literal["unknown", "hypothesis", "confirmed"]
    color: str | None = None
    hold_ids: list[str] = Field(default_factory=list)
    support_hold_ids: list[str] = Field(default_factory=list)
    observed_hold_ids: list[str] = Field(default_factory=list)
    distinct_hold_color_counts: dict[str, int] = Field(default_factory=dict)
    dominant_color_share: float | None = Field(default=None, ge=0, le=1)
    color_evidence: dict[str, ColorEvidence] = Field(default_factory=dict)
    method: str | None = None


class ContactObservations(ArtifactModel):
    limb: Limb
    hold_id: str
    observed_sec: float = Field(ge=0)
    low_visibility_sec: float = Field(default=0, ge=0)


class HipCenter(ArtifactModel):
    first_xy: tuple[float, float] = Field(alias="firstXY")
    last_xy: tuple[float, float] = Field(alias="lastXY")
    visible_samples: int = Field(ge=0)


class JointAngles(ArtifactModel):
    first: int
    last: int
    min: int | None = None
    median: int | None = None
    max: int | None = None
    visible_samples: int = Field(ge=0)


class MovementObservations(ArtifactModel):
    sample_count: int = Field(default=0, ge=0)
    pose_samples: int = Field(default=0, ge=0)
    visible_torso_samples: int = Field(default=0, ge=0)
    wall_alignment_samples: dict[CameraState, int] = Field(default_factory=dict)
    limb_states: dict[Limb, dict[LimbState, int]] = Field(default_factory=dict)
    contact_ids: list[str] = Field(default_factory=list)
    joint_angles_2d_deg: dict[Joint, JointAngles] = Field(default_factory=dict, alias="jointAngles2dDeg")
    hip_center_in_image: HipCenter | None = None


class Coverage(ArtifactModel):
    samples: int = Field(ge=0)
    sample_fps: float = Field(gt=0)
    pose_samples: int = Field(ge=0)
    visible_torso_samples: int = Field(ge=0)
    wall_alignment_samples: dict[CameraState, int]
    tentative_contacts: int = Field(ge=0)
    hold_count: int = Field(ge=0)


class _Event(ArtifactModel):
    id: str
    start_sec: float = Field(ge=0)
    end_sec: float
    usable_for_advice: bool
    hold_ids: list[str]

    @model_validator(mode="after")
    def check_time_window(self) -> Self:
        if self.start_sec >= self.end_sec:
            raise ValueError("An event must have a positive duration")
        return self


class ContactEvent(_Event):
    type: Literal["tentativeContact"]
    observations: ContactObservations

    @model_validator(mode="after")
    def check_observed_duration(self) -> Self:
        # В сохранённых наблюдениях длительность округлена до миллисекунд
        if self.observations.low_visibility_sec > self.observations.observed_sec + 0.001:
            raise ValueError("Low visibility exceeds the observed contact duration")
        if self.observations.observed_sec > self.end_sec - self.start_sec + 0.001:
            raise ValueError("Observed time exceeds the contact interval")
        if self.hold_ids != [self.observations.hold_id]:
            raise ValueError("The contact must refer to its observed hold")
        return self


@dataclass
class ContactInterval:
    """Измерения до округления и нумерации событий в хронологическом порядке"""

    limb: Limb
    hold_id: str
    start_sec: float
    end_sec: float
    observed_sec: float = 0.0
    low_visibility_sec: float = 0.0


def ordered_contact_events(intervals: list[ContactInterval]) -> list[ContactEvent]:
    by_time = sorted(intervals, key=lambda item: (item.start_sec, item.limb))
    return [
        ContactEvent(
            id=f"contact-{i}",
            type="tentativeContact",
            usable_for_advice=item.observed_sec >= 0.75 * (item.end_sec - item.start_sec),
            hold_ids=[item.hold_id],
            start_sec=item.start_sec,
            end_sec=item.end_sec,
            observations=ContactObservations(
                limb=item.limb,
                hold_id=item.hold_id,
                observed_sec=round(item.observed_sec, 3),
                low_visibility_sec=round(item.low_visibility_sec, 3),
            ),
        )
        for i, item in enumerate(by_time, 1)
    ]


class MovementWindow(_Event):
    type: Literal["movementWindow"]
    observations: MovementObservations


class AttemptSummary(_Event):
    type: Literal["attemptSummary"]
    observations: Coverage


type TimelineEvent = Annotated[
    ContactEvent | MovementWindow | AttemptSummary,
    Field(discriminator="type"),
]


class ContactTrack(VersionedArtifact):
    frames: list[ContactFrame]
    events: list[ContactEvent]
    hold_scope: Literal["all", "route"] | None = None
    route: RouteResult | None = None

    @model_validator(mode="after")
    def check_timeline(self) -> Self:
        if any(right.t <= left.t for left, right in pairwise(self.frames)):
            raise ValueError("Contact frame times must increase")
        if len({event.id for event in self.events}) != len(self.events):
            raise ValueError("Contact event IDs must be unique")
        return self


class EpisodeTimeline(VersionedArtifact):
    duration_sec: float = Field(gt=0)
    video: VideoInfo | None = None
    holds: list[SegmentedHold]
    events: list[TimelineEvent]
    coverage: Coverage | None = None
    route: RouteResult
    limitations: list[str]
    interpretation: str = ""

    @model_validator(mode="after")
    def check_events(self) -> Self:
        event_ids = {event.id for event in self.events}
        if len(event_ids) != len(self.events):
            raise ValueError("Event IDs must be unique within the timeline")
        if any(event.end_sec > self.duration_sec + 0.001 for event in self.events):
            raise ValueError("An event extends beyond the video")
        return self
