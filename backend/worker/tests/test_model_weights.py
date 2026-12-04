import hashlib
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from infrastructure import model_weights


class ModelWeightsTests(unittest.TestCase):
    def setUp(self):
        scratch = TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        root = Path(scratch.name)
        self.source = root / "source"
        self.contents = b"example model bytes"
        self.source.write_bytes(self.contents)
        self.directory = root / "models"
        self.model = self.directory / "example.pt"
        digest = hashlib.sha256(self.contents).hexdigest()
        self.enterContext(patch.object(model_weights, "MODEL_WEIGHTS", {
            self.model.name: (self.source.as_uri(), digest),
        }))

    def test_installs_missing_files_and_reuses_verified_cache_offline(self):
        model_weights.ensure_weights(self.directory)
        self.assertEqual(self.model.read_bytes(), self.contents)

        self.source.unlink()
        model_weights.ensure_weights(self.directory)
        self.assertEqual(self.model.read_bytes(), self.contents)

    def test_failed_download_preserves_existing_file_until_verified_replacement(self):
        self.directory.mkdir()
        self.model.write_bytes(b"old model")
        self.source.write_bytes(b"bad download")
        with self.assertRaisesRegex(RuntimeError, r"SHA-256 mismatch for example\.pt"):
            model_weights.ensure_weights(self.directory)
        self.assertEqual(self.model.read_bytes(), b"old model")
        self.assertEqual(list(self.directory.iterdir()), [self.model])

        self.source.write_bytes(self.contents)
        model_weights.ensure_weights(self.directory)
        self.assertEqual(self.model.read_bytes(), self.contents)

    def test_missing_source_leaves_no_partial_file(self):
        self.source.unlink()
        with self.assertRaisesRegex(RuntimeError, r"Could not prepare model .*example\.pt"):
            model_weights.ensure_weights(self.directory)
        self.assertEqual(list(self.directory.iterdir()), [])

    def test_concurrent_workers_publish_only_verified_files(self):
        with ThreadPoolExecutor(max_workers=4) as executor:
            list(executor.map(model_weights.ensure_weights, [self.directory] * 4))
        self.assertEqual(self.model.read_bytes(), self.contents)
        self.assertEqual(list(self.directory.iterdir()), [self.model])
