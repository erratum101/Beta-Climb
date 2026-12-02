"""Итог анализа видео для публикации"""

from dataclasses import dataclass
from datetime import timedelta
from enum import StrEnum

from service.feedback.models import PublishedFeedback


class VideoStatus(StrEnum):
    PROCESSING = "processing"
    READY = "ready"
    LIMITED = "limited"  # Анализ завершён, но запись позволяет сделать лишь ограниченные выводы
    REJECTED = "rejected"
    FAILED = "failed"


@dataclass(frozen=True)
class AnalysisComment:
    timecode: timedelta
    text: str


@dataclass(frozen=True)
class AnalysisOutcome:
    status: VideoStatus
    duration_seconds: float
    feedback: PublishedFeedback
    comments: tuple[AnalysisComment, ...]

    @classmethod
    def from_feedback(cls, feedback: PublishedFeedback) -> "AnalysisOutcome":
        return cls(
            status=VideoStatus.LIMITED if feedback.limitations else VideoStatus.READY,
            duration_seconds=feedback.duration_sec,
            feedback=feedback,
            comments=tuple(
                AnalysisComment(timecode=timedelta(seconds=moment.time_sec), text=moment.action)
                for moment in feedback.moments
            ),
        )
