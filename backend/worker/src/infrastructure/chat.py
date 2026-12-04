"""Text chat completions used by the video analysis worker."""

from collections.abc import Sequence

import httpx
from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

from service.llm import ChatMessage, LLMError


class ChatSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="LLM__", populate_by_name=True, extra="ignore", hide_input_in_errors=True,
    )

    url: str = "https://api.deepseek.com/chat/completions"
    model: str = "deepseek-flash"
    api_key: SecretStr | None = Field(default=None, validation_alias="DEEPSEEK_API_KEY")


class ChatCompletionsClient:
    """Send text completions directly to DeepSeek."""

    def __init__(self, http: httpx.AsyncClient, settings: ChatSettings) -> None:
        self._http = http
        try:
            url = httpx.URL(settings.url)
        except httpx.InvalidURL:
            raise LLMError("Invalid DeepSeek endpoint") from None
        if (
            url.scheme != "https"
            or url.host != "api.deepseek.com"
            or url.port is not None
            or url.path not in {"/chat/completions", "/v1/chat/completions"}
            or url.userinfo
            or url.query
            or url.fragment
        ):
            raise LLMError("LLM__URL must be the HTTPS chat completions endpoint on api.deepseek.com")
        self._url = url
        self._model = settings.model.strip()
        if not self._model:
            raise LLMError("LLM__MODEL must specify a DeepSeek model")

        token = settings.api_key.get_secret_value().strip() if settings.api_key else ""
        if not token or not token.isascii() or not token.isprintable():
            raise LLMError("DEEPSEEK_API_KEY is missing or malformed")
        self._headers = httpx.Headers({"Authorization": f"Bearer {token}"})

    async def complete(self, messages: Sequence[ChatMessage]) -> str:
        payload = {"model": self._model, "messages": list(messages), "stream": False}

        try:
            response = await self._http.post(
                self._url,
                headers=self._headers,
                json=payload,
                timeout=httpx.Timeout(connect=10.0, read=360.0, write=30.0, pool=10.0),
                follow_redirects=False,
            )

        except httpx.RequestError as exc:
            raise LLMError(f"DeepSeek request failed ({type(exc).__name__})", retryable=True) from None

        if not response.is_success:
            status = response.status_code
            raise LLMError(f"DeepSeek returned HTTP {status}", retryable=status in {408, 429} or status >= 500)

        try:
            choice = response.json()["choices"][0]

            if choice["finish_reason"] != "stop":
                raise LLMError("DeepSeek returned an incomplete chat completion")

            content = choice["message"]["content"]

        except (ValueError, KeyError, IndexError, TypeError):
            raise LLMError("DeepSeek returned an invalid chat completion") from None

        if not isinstance(content, str) or not content.strip():
            raise LLMError("DeepSeek returned an empty chat completion")

        return content
