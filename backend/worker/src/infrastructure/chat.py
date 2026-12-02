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

    url: str | None = None
    model: str | None = None
    reasoning_effort: str = "low"
    api_key: SecretStr | None = Field(default=None, validation_alias="DEEPSEEK_API_KEY")
    oauth_token: SecretStr | None = Field(default=None, validation_alias="MEMORY_ELIZA_OAUTH_TOKEN")


class ChatCompletionsClient:
    """Send only the credential issued for the configured provider."""

    def __init__(self, http: httpx.AsyncClient, settings: ChatSettings) -> None:
        self._http = http
        default_url = "https://api.deepseek.com/chat/completions"
        if settings.oauth_token and not settings.api_key:
            default_url = "https://api.eliza.yandex.net/raw/zai/v1/chat/completions"
        try:
            url = httpx.URL(default_url if settings.url is None else settings.url)
        except httpx.InvalidURL:
            raise LLMError("Invalid LLM endpoint") from None
        if (
            url.scheme != "https"
            or url.host not in {"api.deepseek.com", "api.eliza.yandex.net"}
            or url.port is not None
            or url.userinfo
            or url.query
            or url.fragment
        ):
            raise LLMError("LLM__URL must be an HTTPS chat endpoint on api.deepseek.com or api.eliza.yandex.net")
        self._url = url
        if url.host == "api.deepseek.com":
            self._provider = "DeepSeek"
            default_model = "deepseek-flash"
            credential, key_name = settings.api_key, "DEEPSEEK_API_KEY"
        else:
            self._provider = "Eliza"
            default_model = "glm-5.3-flash"
            credential, key_name = settings.oauth_token, "MEMORY_ELIZA_OAUTH_TOKEN"

        self._model = (default_model if settings.model is None else settings.model).strip()
        if not self._model:
            raise LLMError("LLM__MODEL must specify a model")
        self._reasoning_effort = None
        if self._provider == "Eliza" and self._model == "glm-5.3-flash" and url.path.startswith("/raw/zai/"):
            self._reasoning_effort = settings.reasoning_effort
            if self._reasoning_effort not in {"low", "high", "max"}:
                raise LLMError("LLM__REASONING_EFFORT must be low, high or max")

        token = credential.get_secret_value().strip() if credential else ""
        if not token or not token.isascii() or not token.isprintable():
            raise LLMError(f"{key_name} is missing or malformed")
        self._headers = httpx.Headers({"Authorization": f"Bearer {token}"})

    async def complete(self, messages: Sequence[ChatMessage]) -> str:
        payload = {"model": self._model, "messages": list(messages), "stream": False}

        if self._reasoning_effort is not None:
            payload["reasoning_effort"] = self._reasoning_effort

        try:
            response = await self._http.post(
                self._url,
                headers=self._headers,
                json=payload,
                timeout=httpx.Timeout(connect=10.0, read=360.0, write=30.0, pool=10.0),
                follow_redirects=False,
            )

        except httpx.RequestError as exc:
            raise LLMError(f"{self._provider} request failed ({type(exc).__name__})", retryable=True) from None

        if not response.is_success:
            status = response.status_code
            raise LLMError(f"{self._provider} returned HTTP {status}", retryable=status in {408, 429} or status >= 500)

        try:
            choice = response.json()["choices"][0]

            if choice["finish_reason"] != "stop":
                raise LLMError(f"{self._provider} returned an incomplete chat completion")

            content = choice["message"]["content"]

        except (ValueError, KeyError, IndexError, TypeError):
            raise LLMError(f"{self._provider} returned an invalid chat completion") from None

        if not isinstance(content, str) or not content.strip():
            raise LLMError(f"{self._provider} returned an empty chat completion")

        return content
