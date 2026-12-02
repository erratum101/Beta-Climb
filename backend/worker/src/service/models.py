"""Общие правила представления моделей анализа в JSON"""

from typing import Literal

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class ArtifactModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        allow_inf_nan=False,
        extra="forbid",
    )


class VersionedArtifact(ArtifactModel):
    schema_version: Literal[1] = 1
