import unittest

import httpx

from infrastructure.chat import ChatSettings
from service.llm import LLMError


class MissingCredentialTests(unittest.IsolatedAsyncioTestCase):
    async def test_video_stages_can_start_and_advice_reports_the_missing_key(self):
        from app.main import open_chat

        async with httpx.AsyncClient() as http:
            client = open_chat(http, ChatSettings(api_key=None))
            with self.assertRaisesRegex(LLMError, "DEEPSEEK_API_KEY"):
                await client.complete([])
