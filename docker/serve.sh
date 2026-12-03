#!/bin/sh
# The API stays in the foreground. The analysis worker shares its filesystem.
set -u

if [ -z "${STORAGE_DIR:-}" ] || [ "${STORAGE_DIR#/}" = "$STORAGE_DIR" ]; then
  if [ -n "${RAILWAY_VOLUME_MOUNT_PATH:-}" ]; then
    STORAGE_DIR="$RAILWAY_VOLUME_MOUNT_PATH"
  else
    STORAGE_DIR=/data/media
  fi
fi
export STORAGE_DIR
mkdir -p "$STORAGE_DIR"
export MODELS_DIR="${MODELS_DIR:-/models}"

python_pid=
api_pid=

start_worker() {
  python -m app &
  python_pid=$!
}

stop_all() {
  if [ -n "$python_pid" ]; then
    kill -TERM "$python_pid" 2>/dev/null || true
  fi
  if [ -n "$api_pid" ]; then
    kill -TERM "$api_pid" 2>/dev/null || true
  fi
}
trap stop_all TERM INT

echo "starting api and analysis worker, storage=$STORAGE_DIR" >&2
start_worker
java -jar /app/app.jar &
api_pid=$!

while kill -0 "$api_pid" 2>/dev/null; do
  if ! kill -0 "$python_pid" 2>/dev/null; then
    echo "analysis worker exited, restarting" >&2
    start_worker
  fi
  sleep 2
done

wait "$api_pid"
status=$?
kill -TERM "$python_pid" 2>/dev/null || true
exit "$status"
