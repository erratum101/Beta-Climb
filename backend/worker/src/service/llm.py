"""Интерфейс чат-модели для подготовки рекомендаций"""

from collections.abc import Sequence
from typing import Literal, Protocol, TypedDict


class ChatMessage(TypedDict):
    role: Literal["system", "user", "assistant"]
    content: str


class ChatClient(Protocol):
    async def complete(self, messages: Sequence[ChatMessage]) -> str: ...


class LLMError(RuntimeError):
    """Ошибку можно безопасно сохранить в задаче. Решение о повторной попытке принимает воркер"""

    def __init__(self, message: str, *, retryable: bool = False) -> None:
        super().__init__(message)
        self.retryable = retryable
