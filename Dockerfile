FROM eclipse-temurin:25-jdk AS api
WORKDIR /app/api
COPY backend/api/gradle gradle
COPY backend/api/gradlew backend/api/settings.gradle.kts backend/api/build.gradle.kts ./
COPY backend/migrations /app/migrations
COPY backend/api/src src
RUN chmod +x gradlew && ./gradlew bootJar --no-daemon

FROM python:3.12-slim-bookworm AS worker-constraints
WORKDIR /build
RUN pip install --no-cache-dir poetry==2.3.3 poetry-plugin-export==1.10.0
COPY backend/worker/pyproject.toml backend/worker/poetry.lock ./
RUN poetry export --format constraints.txt --without-hashes --output /constraints.txt

# One Railway service, one filesystem: the API writes the upload and this process reads it.
FROM python:3.12-slim-bookworm
ENV PYTHONUNBUFFERED=1 \
    MODELS_DIR=/models \
    OMP_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1 \
    FRAME_REVIEW_ENABLED=false

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates curl gnupg ffmpeg libgl1 libglib2.0-0 libgomp1 libportaudio2 \
    && curl -fsSL https://packages.adoptium.net/artifactory/api/gpg/key/public \
        | gpg --dearmor -o /usr/share/keyrings/adoptium.gpg \
    && echo "deb [signed-by=/usr/share/keyrings/adoptium.gpg] https://packages.adoptium.net/artifactory/deb bookworm main" \
        > /etc/apt/sources.list.d/adoptium.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends temurin-25-jre \
    && rm -rf /var/lib/apt/lists/* \
    && java -version

COPY --from=worker-constraints /constraints.txt /tmp/constraints.txt
RUN pip install --no-cache-dir --no-deps --constraint /tmp/constraints.txt \
        --index-url https://download.pytorch.org/whl/cpu torch torchvision

RUN python - <<'PY'
import hashlib
import urllib.request
from pathlib import Path

files = [
    (
        "holds.pt",
        "https://huggingface.co/samolego/yolo-holds/resolve/d8783875ee4012c4c2813aa335abeb716cc53eb0/model.pt",
        "79199357232266bf6ceb248a83058b6f115188debc1e368a1d3801ad1c47d9ac",
    ),
    (
        "mobile_sam.pt",
        "https://github.com/ultralytics/assets/releases/download/v8.3.0/mobile_sam.pt",
        "6dbb90523a35330fedd7f1d3dfc66f995213d81b29a5ca8108dbcdd4e37d6c2f",
    ),
    (
        "pose_landmarker_heavy.task",
        "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task",
        "64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b",
    ),
]
root = Path("/models")
root.mkdir(parents=True, exist_ok=True)
for name, url, digest in files:
    destination = root / name
    request = urllib.request.Request(url, headers={"User-Agent": "betaclimb-worker"})
    with urllib.request.urlopen(request, timeout=180) as response, destination.open("wb") as output:
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            output.write(chunk)
    actual = hashlib.sha256(destination.read_bytes()).hexdigest()
    if actual != digest:
        raise SystemExit(f"{name} sha256 {actual} != {digest}")
PY

WORKDIR /tmp/worker
COPY backend/worker/pyproject.toml ./
COPY backend/worker/src ./src
RUN pip install --no-cache-dir --constraint /tmp/constraints.txt .

WORKDIR /app
COPY --from=api /app/api/build/libs/api-1.0-SNAPSHOT.jar /app/app.jar
COPY docker/serve.sh /serve.sh
RUN sed -i 's/\r$//' /serve.sh && chmod +x /serve.sh

EXPOSE 8080
ENTRYPOINT ["/serve.sh"]
