FROM python:3.12-slim-bookworm AS dependencies
WORKDIR /build
RUN pip install --no-cache-dir poetry==2.3.3 poetry-plugin-export==1.10.0
COPY pyproject.toml poetry.lock ./
RUN poetry export --format constraints.txt --without-hashes --output /constraints.txt

FROM python:3.12-slim-bookworm
ENV PYTHONUNBUFFERED=1 \
    MODELS_DIR=/models
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg libgl1 libglib2.0-0 libgomp1 libportaudio2 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=dependencies /constraints.txt /tmp/constraints.txt
# The vision tasks run on the CPU. Select the matching CPU wheels before
# installing the worker so pip resolves their dependencies without CUDA.
RUN pip install --no-cache-dir --no-deps --constraint /tmp/constraints.txt \
    --index-url https://download.pytorch.org/whl/cpu torch torchvision
COPY pyproject.toml ./
COPY src ./src
RUN --mount=type=cache,target=/root/.cache/pip pip install --constraint /tmp/constraints.txt .
CMD ["python", "-m", "app"]
