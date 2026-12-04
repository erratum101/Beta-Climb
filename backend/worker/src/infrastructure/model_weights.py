"""Prepare the pinned vision model files used by the video analysis worker."""

import argparse
import hashlib
import logging
from http.client import HTTPException
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen


MODEL_WEIGHTS: dict[str, tuple[str, str]] = {
    "holds.pt": (
        "https://huggingface.co/samolego/yolo-holds/resolve/d8783875ee4012c4c2813aa335abeb716cc53eb0/model.pt",
        "79199357232266bf6ceb248a83058b6f115188debc1e368a1d3801ad1c47d9ac",
    ),
    "mobile_sam.pt": (
        "https://github.com/ultralytics/assets/releases/download/v8.3.0/mobile_sam.pt",
        "6dbb90523a35330fedd7f1d3dfc66f995213d81b29a5ca8108dbcdd4e37d6c2f",
    ),
    "pose_landmarker_heavy.task": (
        "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task",
        "64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b",
    ),
}


def _download(destination: Path, url: str, expected: str) -> None:
    logging.getLogger(__name__).info("Downloading model %s", destination.name)
    request = Request(url, headers={"User-Agent": "betaclimb-worker"})
    with TemporaryDirectory(prefix=f".{destination.name}-", dir=destination.parent) as staging:
        pending = Path(staging) / destination.name
        digest = hashlib.sha256()
        with urlopen(request, timeout=180) as response, pending.open("wb") as output:
            while chunk := response.read(1024 * 1024):
                output.write(chunk)
                digest.update(chunk)
        actual = digest.hexdigest()
        if actual != expected:
            raise RuntimeError(f"SHA-256 mismatch for {destination.name}: expected {expected}, received {actual}")
        pending.replace(destination)


def ensure_weights(directory: Path) -> None:
    """Reuse verified local files and atomically install missing or damaged models."""
    directory.mkdir(parents=True, exist_ok=True)
    for name, (url, expected) in MODEL_WEIGHTS.items():
        destination = directory / name
        try:
            if destination.is_file():
                with destination.open("rb") as cached:
                    if hashlib.file_digest(cached, "sha256").hexdigest() == expected:
                        continue
            _download(destination, url, expected)
        except (OSError, HTTPException) as error:
            raise RuntimeError(f"Could not prepare model {destination}: {error}") from error


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="directory to store the model files")
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    try:
        ensure_weights(parser.parse_args().directory)
    except (OSError, RuntimeError) as error:
        parser.exit(1, f"{error}\n")
