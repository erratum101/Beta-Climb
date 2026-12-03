import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from pydantic import ValidationError

from app.main import create_storage
from app.settings import load_settings
from infrastructure.files import FileArtifactStore
from infrastructure.s3 import S3ArtifactStore, S3Settings


class SettingsTests(unittest.TestCase):
    def test_configured_clients_use_existing_names_and_exported_values_win(self):
        with TemporaryDirectory() as directory:
            config_file = Path(directory) / "worker.env"
            config_file.write_text(
                "S3__BUCKET_NAME=file-bucket\nS3__ENDPOINT_URL=http://s3.local\n"
                "S3__REGION_NAME=local\nS3__ACCESS_KEY=example-access\nS3__SECRET_KEY=example-secret\n"
                "LLM__MODEL=example-model\nLLM__REASONING_EFFORT=high\n"
                "MEMORY_ELIZA_OAUTH_TOKEN=example-token\n",
                encoding="utf-8",
            )
            with patch.dict(os.environ, {"ENV_FILES": str(config_file), "S3__BUCKET_NAME": "exported-bucket",
                                         "LLM__URL": "https://api.eliza.yandex.net/test"}, clear=True):
                settings = load_settings()
                s3 = S3Settings()
                self.assertIsInstance(create_storage(settings), S3ArtifactStore)

        self.assertEqual(s3.bucket_name, "exported-bucket")
        self.assertEqual(s3.endpoint_url, "http://s3.local")
        self.assertEqual(s3.region_name, "local")
        self.assertEqual(s3.access_key.get_secret_value(), "example-access")
        self.assertEqual(s3.secret_key.get_secret_value(), "example-secret")
        self.assertEqual(settings.llm.oauth_token.get_secret_value(), "example-token")
        self.assertEqual(settings.llm.url, "https://api.eliza.yandex.net/test")
        self.assertEqual(settings.llm.model, "example-model")
        self.assertEqual(settings.llm.reasoning_effort, "high")

    def test_managed_s3_wins_over_the_volume_and_requires_complete_settings(self):
        with TemporaryDirectory() as directory:
            with patch.dict(os.environ, {"STORAGE_DIR": directory, "S3__SECRET_KEY": "private-test-value"}, clear=True):
                self.assertIsInstance(create_storage(load_settings()), FileArtifactStore)
                os.environ["STORAGE_BACKEND"] = "s3"
                with self.assertRaises(ValidationError) as error:
                    create_storage(load_settings())
                self.assertNotIn("private-test-value", str(error.exception))
