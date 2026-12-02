"""Модели ответа тренера, измерений и результатов анализа для API"""

from collections.abc import Mapping
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, StringConstraints

from service.analysis.models import HipCenter, Limb, RouteResult
from service.models import ArtifactModel
from service.video.models import SegmentedHold


type Category = Literal["feet", "body", "sequence", "balance", "setup"]
type Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=450)]


class Suggestion(BaseModel):
    """Каждый совет проверяется отдельно, чтобы ошибка в одном совете не влияла на остальные"""

    model_config = ConfigDict(extra="forbid")

    category: Category
    title: Text
    problem: Text
    action: Text
    evidence_refs: list[str] = Field(alias="evidenceRefs", min_length=1, max_length=12)
    principle_ids: list[str] = Field(alias="principleIds", min_length=1)


class CoachReply(BaseModel):
    model_config = ConfigDict(extra="forbid")

    moments: list[JsonValue] = Field(max_length=12)


class AthleteContext(ArtifactModel):
    """Поля сохранённого профиля спортсмена, которые можно передать тренеру"""

    experience: str | None = None
    disciplines: list[str] | None = None
    height_cm_range: tuple[int, int] | None = None

    @classmethod
    def from_profile(cls, profile: Mapping[str, object]) -> "AthleteContext":
        experience = profile.get("experience")
        disciplines = profile.get("disciplines")
        
        if not isinstance(disciplines, list) or not all(isinstance(d, str) for d in disciplines):
            disciplines = None

        height = profile.get("heightCm")
        height_range = None
        
        if profile.get("consentAccepted") is True and type(height) is int and 120 <= height <= 250:
            lower = height - height % 5
            height_range = (lower, min(lower + 4, 250))

        return cls(
            experience=experience if isinstance(experience, str) else None,
            disciplines=disciplines,
            height_cm_range=height_range,
        )


class Proximity(ArtifactModel):
    limb: Limb
    hold_id: str
    observed_sec: float = Field(gt=0)


class JointChange(ArtifactModel):
    first: int
    last: int
    visible_samples: int = Field(ge=0)


type Measurement = Proximity | HipCenter | JointChange


class AnchorObservation(ArtifactModel):
    field: str
    value: Measurement


class Source(ArtifactModel):
    author: str
    title: str
    url: str


class PublishedSource(Source):
    id: str


class PublishedMoment(ArtifactModel):
    id: str
    category: Category
    title: str
    time_sec: float = Field(ge=0)
    start_sec: float = Field(ge=0)
    end_sec: float = Field(gt=0)
    problem: str
    happened: str
    action: str
    primary: bool
    hold_ids: list[str]
    evidence_ids: list[str]
    anchor_observation: AnchorObservation
    principle_ids: list[str]
    sources: list[PublishedSource]


class PublishedFeedback(ArtifactModel):
    duration_sec: float = Field(gt=0)
    holds: list[SegmentedHold]
    route: RouteResult
    moments: list[PublishedMoment] = Field(max_length=3)
    primary_action: str
    limitations: list[str]
