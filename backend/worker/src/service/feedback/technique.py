"""Загрузка промпта тренера и справочника по технике из установленного пакета"""

from importlib.resources import files

from service.feedback.models import Source
from service.models import ArtifactModel


class Principle(ArtifactModel):
    phase: str
    principle: str
    when: str
    observation: str
    alternative: str
    camera_limit: str
    source_ids: list[str]


class TechniqueCatalog(ArtifactModel):
    principles: dict[str, Principle]
    sources: dict[str, Source]


COACH_PROMPT = files("service").joinpath("prompts", "climbing_coach.ru.md").read_text(encoding="utf-8")
CATALOG = TechniqueCatalog.model_validate_json(
    files("service").joinpath("knowledge", "climbing.ru.json").read_bytes()
)
