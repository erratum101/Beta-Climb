"""Операции с объектным хранилищем для обмена артефактами между этапами обработки"""

from pathlib import Path
from typing import Protocol


class ArtifactStore(Protocol):
    def download(self, key: str, destination: Path) -> None: ...

    def upload(self, source: Path, key: str) -> None: ...

    def delete(self, key: str) -> None: ...
