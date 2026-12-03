"""Однократное декодирование загруженного видео с общей шкалой времени для всех этапов анализа"""

from __future__ import annotations

import json
import logging
import math
import subprocess
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import TYPE_CHECKING

from .models import DecodedVideoInfo

logger = logging.getLogger(__name__)

if TYPE_CHECKING:
    import cv2
    from cv2.typing import MatLike


class VideoRejected(ValueError):
    """Загруженное видео нельзя обработать как одну короткую попытку"""


MAX_ATTEMPT_SEC = 60.0
TOO_LONG = "Загрузите одну попытку длительностью до 60 секунд."
NO_FRAMES = "В записи нет доступных кадров."
UNREADABLE = "Не удалось прочитать видео. Загрузите файл MP4, MOV или WebM."
# Принимаем только автономные контейнеры: FFmpeg открывает и плейлисты с внешними источниками.
CONTAINERS = [
    "-protocol_whitelist", "file,pipe",
    "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi",
]
# libx264 в образе 8-битный, а HEVC с телефона часто 10-битный. Конвертация до кодера, не флагом -pix_fmt.
NORMALIZE = (
    "setpts=PTS-STARTPTS,fps=30,"
    "scale=w='min(1280,iw)':h='min(1280,ih)'"
    ":force_original_aspect_ratio=decrease:force_divisible_by=2,"
    "format=yuv420p,setsar=1"
)
# Второй проход без setpts: у части роликов нет меток времени и первый граф не даёт ни кадра.
NORMALIZE_FALLBACK = (
    "scale=w='min(1280,iw)':h='min(1280,ih)'"
    ":force_original_aspect_ratio=decrease:force_divisible_by=2,"
    "format=yuv420p,fps=30,setsar=1"
)


def clip_window(payload: object) -> tuple[float, float] | None:
    """Выбранный на клиенте фрагмент попытки, если он короче минуты."""
    if not isinstance(payload, dict):
        return None
    start = payload.get("trimStartSec", payload.get("start"))
    end = payload.get("trimEndSec", payload.get("end"))
    try:
        start_sec, end_sec = float(start), float(end)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(start_sec) or not math.isfinite(end_sec):
        return None
    if start_sec < 0 or end_sec - start_sec <= 0.05 or end_sec - start_sec > MAX_ATTEMPT_SEC:
        return None
    return start_sec, end_sec


def _durations(info: dict) -> list[float]:
    streams = info.get("streams") or []
    raw = [streams[0].get("duration") if streams else None, (info.get("format") or {}).get("duration")]
    found = []
    for value in raw:
        if value in (None, "", "N/A"):
            continue
        try:
            number = float(value)
        except (TypeError, ValueError):
            continue
        if math.isfinite(number) and number > 0:
            found.append(number)
    return found


def attempt_span(durations: list[float], start: float, end: float | None) -> tuple[float, float | None]:
    """Окно нормализации. Конец None — весь файл. Отказ, только если все известные длительности длиннее минуты."""
    known = [item for item in durations if math.isfinite(item) and item > 0]
    start = max(0.0, start)
    if end is not None:
        end = float(end)
        if end - start > MAX_ATTEMPT_SEC:
            raise VideoRejected(TOO_LONG)
        if end - start <= 0.05:
            raise VideoRejected(NO_FRAMES)
        return start, end
    # Одно завышенное поле не отвергает файл: длиннее минуты он только если так говорят все поля.
    if known and min(known) > MAX_ATTEMPT_SEC:
        raise VideoRejected(TOO_LONG)
    return start, None


def _probe(source: Path) -> dict:
    probe = subprocess.run(
        [
            "ffprobe", "-v", "error", *CONTAINERS,
            "-select_streams", "v:0",
            "-show_entries", "stream=width,height,duration:format=duration",
            "-of", "json", str(source),
        ],
        capture_output=True,
        timeout=30,
    )
    if probe.returncode:
        raise VideoRejected(UNREADABLE)
    return json.loads(probe.stdout)


def prepare_video(
    source: Path,
    output: Path,
    thumbnail: Path,
    *,
    start_sec: float = 0.0,
    end_sec: float | None = None,
) -> None:
    if not source.is_file():
        raise FileNotFoundError(source)

    info = _probe(source)
    streams = info.get("streams") or []
    width, height = (streams[0].get("width"), streams[0].get("height")) if streams else (None, None)
    if not isinstance(width, int) or not isinstance(height, int) or min(width, height) < 2:
        raise VideoRejected("В файле отсутствует видеодорожка.")

    start, end = attempt_span(_durations(info), start_sec, end_sec)
    encoded_info = _encode(source, output, start, end)
    encoded_duration = min(_durations(encoded_info), default=0)
    # 1801-й кадр при 30 к/с — признак, что исходник длиннее минуты.
    if encoded_duration > MAX_ATTEMPT_SEC + 0.02:
        raise VideoRejected(TOO_LONG)

    import cv2

    with capture(output, reject=True) as cap:
        ok, first_frame = cap.read()
        if not ok:
            raise VideoRejected(NO_FRAMES if encoded_duration <= 0 else "Не удалось прочитать первый кадр.")
        write_thumbnail(first_frame, thumbnail)


def transcode_command(
    source: Path,
    output: Path,
    start: float,
    end: float | None,
    filters: str,
    *,
    accurate_seek: bool = False,
) -> list[str]:
    """Команда нормализации. Без -xerror: один битый кадр не обрывает всю дорожку."""
    seek_before = start > 0.02 and not accurate_seek
    seek_after = start > 0.02 and accurate_seek
    return [
        "ffmpeg", "-nostdin", "-hide_banner", "-v", "error", "-y",
        "-fflags", "+discardcorrupt+genpts",
        "-err_detect", "ignore_err",
        *(["-ss", f"{start:.3f}"] if seek_before else []),
        *CONTAINERS, "-i", str(source),
        *(["-ss", f"{start:.3f}"] if seek_after else []),
        *(["-t", f"{end - start:.3f}"] if end is not None else []),
        "-map", "0:v:0", "-an", "-sn", "-dn",
        "-vf", filters,
        # Кадр сверх лимита нужен, когда длительность в метаданных отсутствует или занижена.
        "-frames:v", "1801",
        "-max_muxing_queue_size", "1024",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-f", "mp4", str(output),
    ]


def _encode(source: Path, output: Path, start: float, end: float | None) -> dict:
    commands = [
        transcode_command(source, output, start, end, NORMALIZE),
        transcode_command(source, output, start, end, NORMALIZE_FALLBACK, accurate_seek=True),
    ]
    for command in commands:
        output.unlink(missing_ok=True)
        encoded = subprocess.run(command, capture_output=True, timeout=240)
        error = encoded.stderr.decode(errors="replace")
        if any(message in error for message in ("No space left", "Permission denied", "Unknown encoder")):
            raise RuntimeError("Worker could not encode the local video")
        try:
            return _probe(output)
        except VideoRejected:
            logger.warning("prepare_video decode failed: %s", error[-500:])
    raise VideoRejected("Не удалось декодировать видеодорожку до конца.")


def write_thumbnail(frame: MatLike, target: Path) -> None:
    import cv2

    height, width = frame.shape[:2]
    scale = 480 / max(height, width)
    
    if scale < 1:
        size = (max(1, round(width * scale)), max(1, round(height * scale)))
        frame = cv2.resize(frame, size, interpolation=cv2.INTER_AREA)
    
    if not cv2.imwrite(str(target), frame, [cv2.IMWRITE_JPEG_QUALITY, 85]):
        raise OSError("Could not write video thumbnail")


@contextmanager
def capture(source: Path, *, reject: bool = False) -> Iterator[cv2.VideoCapture]:
    import cv2

    cap = cv2.VideoCapture(str(source))
    try:
        if not cap.isOpened():
            if reject:
                raise VideoRejected("Не удалось открыть видеодорожку.")
            
            raise RuntimeError("Normalized video is unavailable")
        
        yield cap
    
    finally:
        cap.release()


def video_info(cap: cv2.VideoCapture) -> DecodedVideoInfo:
    import cv2

    fps = cap.get(cv2.CAP_PROP_FPS)
    count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    
    if not math.isfinite(fps) or fps <= 0 or count < 1:
        raise RuntimeError("Invalid normalized video metadata")
    
    return DecodedVideoInfo(
        width=int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
        height=int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
        fps=fps,
        frame_count=count,
        duration_sec=round(count / fps, 5),
    )


def read_frame(cap: cv2.VideoCapture, index: int) -> MatLike:
    import cv2

    cap.set(cv2.CAP_PROP_POS_FRAMES, index)
    ok, frame = cap.read()
    
    if not ok:
        raise RuntimeError(f"Could not decode normalized frame {index}")
    
    return frame


def weight(models_dir: Path, name: str) -> Path:
    path = models_dir / name
    
    if not path.is_file():
        raise FileNotFoundError(f"Missing worker model {name}")
    
    return path
