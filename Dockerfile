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

COPY backend/worker/src/infrastructure/model_weights.py /tmp/model_weights.py
RUN python /tmp/model_weights.py /models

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
