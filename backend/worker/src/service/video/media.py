"""Однократное декодирование загруженного видео с общей шкалой времени для всех этапов анализа"""

from __future__ import annotations

import json
import logging
import math
import subprocess
import tempfile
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
UNREADABLE = "Не удалось прочитать видео. Подойдёт запись с айфона или андроида: MP4, MOV, M4V, WebM, MKV, 3GP."
# Только целые файлы. Плейлисты не входят в список: FFmpeg стал бы читать внешние адреса.
CONTAINERS = [
    "-protocol_whitelist", "file,pipe",
    "-format_whitelist",
    "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,mpeg,ogg",
]
# libx264 в образе 8-битный, а HEVC с телефона часто 10-битный. Конвертация до кодера, не флагом -pix_fmt.
SCALE = (
    "scale=w='min(1280,iw)':h='min(1280,ih)'"
    ":force_original_aspect_ratio=decrease:force_divisible_by=2,"
    "format=yuv420p,setsar=1"
)
NORMALIZE = f"setpts=PTS-STARTPTS,fps=30,{SCALE}"
# Второй проход без setpts: у части роликов нет меток времени и первый граф не даёт ни кадра.
NORMALIZE_FALLBACK = (
    "scale=w='min(1280,iw)':h='min(1280,ih)'"
    ":force_original_aspect_ratio=decrease:force_divisible_by=2,"
    "format=yuv420p,fps=30,setsar=1"
)
FATAL_ENCODE = ("No space left", "Permission denied", "Unknown encoder")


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


def _main_stream(info: dict) -> dict | None:
    """Первая видеодорожка, которая не является обложкой файла."""
    streams = [item for item in info.get("streams") or [] if isinstance(item, dict)]
    for stream in streams:
        disposition = stream.get("disposition") or {}
        if isinstance(disposition, dict) and disposition.get("attached_pic"):
            continue
        return stream
    return streams[0] if streams else None


def _stream_fps(stream: dict | None) -> float | None:
    if not stream:
        return None
    for key in ("avg_frame_rate", "r_frame_rate"):
        raw = stream.get(key)
        if not isinstance(raw, str) or "/" not in raw:
            continue
        num, den = raw.split("/", 1)
        try:
            denominator = float(den)
            rate = float(num) / denominator if denominator else 0.0
        except ValueError:
            continue
        if 1 <= rate <= 240:
            return rate
    return None


def _durations(info: dict) -> list[float]:
    stream = _main_stream(info)
    raw = [stream.get("duration") if stream else None, (info.get("format") or {}).get("duration")]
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


def _has_picture(info: dict) -> bool:
    stream = _main_stream(info)
    if stream is None:
        return False
    width, height = stream.get("width"), stream.get("height")
    return isinstance(width, int) and isinstance(height, int) and min(width, height) >= 2


def _probe(source: Path) -> dict:
    try:
        probe = subprocess.run(
            [
                "ffprobe", "-v", "error", *CONTAINERS,
                "-select_streams", "v",
                "-show_entries",
                "stream=width,height,duration,codec_name,avg_frame_rate,r_frame_rate,disposition"
                ":format=duration",
                "-of", "json", str(source),
            ],
            capture_output=True,
            timeout=30,
        )
    except subprocess.TimeoutExpired:
        raise VideoRejected(UNREADABLE) from None
    try:
        info = json.loads(probe.stdout)
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise VideoRejected(UNREADABLE) from None
    # Код возврата бывает ненулевым и у читаемого обрезанного файла: важен сам кадр.
    if not isinstance(info, dict) or (probe.returncode and not _has_picture(info)):
        raise VideoRejected(UNREADABLE)
    return info


def _probe_or_none(source: Path) -> dict | None:
    if not source.is_file() or source.stat().st_size < 8:
        return None
    try:
        info = _probe(source)
    except (VideoRejected, subprocess.TimeoutExpired, OSError):
        return None
    return info if _has_picture(info) else None


def prepare_video(
    source: Path,
    output: Path,
    thumbnail: Path,
    *,
    start_sec: float = 0.0,
    end_sec: float | None = None,
    preview: bool = False,
) -> None:
    if not source.is_file():
        raise FileNotFoundError(source)

    info = _probe(source)
    stream = _main_stream(info)
    width = stream.get("width") if stream else None
    height = stream.get("height") if stream else None
    if stream is None or not isinstance(width, int) or not isinstance(height, int) or min(width, height) < 2:
        raise VideoRejected("В файле отсутствует видеодорожка.")

    # Drafts are trimmed by the user after conversion. Only submitted clips are limited to a minute.
    start, end = (0.0, None) if preview else attempt_span(_durations(info), start_sec, end_sec)
    codec = stream.get("codec_name") if isinstance(stream.get("codec_name"), str) else None
    encoded_info = _encode(source, output, start, end, codec=codec, fps=_stream_fps(stream), preview=preview)
    encoded_duration = min(_durations(encoded_info), default=0)
    # 1801-й кадр при 30 к/с — признак, что исходник длиннее минуты.
    if not preview and encoded_duration > MAX_ATTEMPT_SEC + 0.02:
        raise VideoRejected(TOO_LONG)
    # Следующие этапы ходят по номеру кадра. Фрагментированный mp4 для этого не годится.
    if not _indexed_for_opencv(output) and not _repack_indexed(output):
        raise VideoRejected("Не удалось прочитать кадры видео.")

    import cv2

    with capture(output, reject=True) as cap:
        ok, first_frame = cap.read()
        if not ok:
            raise VideoRejected(NO_FRAMES if encoded_duration <= 0 else "Не удалось прочитать первый кадр.")
        if not preview:
            write_thumbnail(first_frame, thumbnail)
    if preview:
        write_draft_samples(output, thumbnail)


def transcode_command(
    source: Path,
    output: Path,
    start: float,
    end: float | None,
    filters: str,
    *,
    accurate_seek: bool = False,
    ignore_editlist: bool = False,
    drop_corrupt: bool = True,
    conceal: bool = False,
    fragmented: bool = False,
    video_map: str = "0:v:0",
    bitstream_filter: str | None = None,
    preview: bool = False,
) -> list[str]:
    """Команда нормализации. Без -xerror: один битый кадр не обрывает всю дорожку."""
    seek_before = start > 0.02 and not accurate_seek
    seek_after = start > 0.02 and accurate_seek
    # discardcorrupt на некоторых роликах с телефона выкидывает все пакеты. Тогда метки собираем заново.
    fflags = "+discardcorrupt+genpts" if drop_corrupt else "+igndts"
    movflags = "+frag_keyframe+empty_moov+default_base_moof" if fragmented else "+faststart"
    return [
        "ffmpeg", "-nostdin", "-hide_banner", "-v", "error", "-y",
        "-fflags", fflags,
        "-err_detect", "ignore_err",
        *(["-ec", "guess_mvs+deblock"] if conceal else []),
        *(["-ignore_editlist", "1"] if ignore_editlist else []),
        *(["-ss", f"{start:.3f}"] if seek_before else []),
        *CONTAINERS, "-i", str(source),
        *(["-ss", f"{start:.3f}"] if seek_after else []),
        *(["-t", f"{end - start:.3f}"] if end is not None else []),
        "-map", video_map, "-an", "-sn", "-dn",
        *(["-bsf:v", bitstream_filter] if bitstream_filter else []),
        "-vf", filters,
        # Кадр сверх лимита нужен, когда длительность в метаданных отсутствует или занижена.
        *([] if preview else ["-frames:v", "1801"]),
        "-max_muxing_queue_size", "1024",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
        "-pix_fmt", "yuv420p", "-movflags", movflags, "-f", "mp4", str(output),
    ]


def _rebuild_filter(fps: float | None) -> str:
    """Шкала времени от номера кадра: пропущенные или огромные метки больше не обнуляют ролик."""
    rate = fps if fps is not None else 30.0
    return f"{SCALE},setpts=N/({rate:.3f}*TB),fps=30"


def _encode(
    source: Path,
    output: Path,
    start: float,
    end: float | None,
    *,
    codec: str | None,
    fps: float | None,
    preview: bool = False,
) -> dict:
    rebuild = _rebuild_filter(fps)
    salvage = dict(
        preview=preview,
        accurate_seek=True,
        ignore_editlist=True,
        drop_corrupt=False,
        conceal=True,
        fragmented=True,
        video_map="0:V:0",
    )
    commands = [
        # V — видео без вложенной обложки, которую часть телефонов кладёт первой дорожкой.
        transcode_command(source, output, start, end, NORMALIZE, video_map="0:V:0", preview=preview),
        transcode_command(source, output, start, end, NORMALIZE_FALLBACK, accurate_seek=True, preview=preview),
        transcode_command(source, output, start, end, rebuild, **salvage),
    ]
    bitstream = {
        "hevc": "filter_units=remove_types=39|40|62|63",
        "h265": "filter_units=remove_types=39|40|62|63",
        "h264": "filter_units=remove_types=6",
    }.get(codec or "")
    if bitstream:
        commands.append(transcode_command(
            source, output, start, end, rebuild, bitstream_filter=bitstream, **salvage,
        ))
    for command in commands:
        info = _transcode(command, output)
        if info is not None:
            return info
    if _salvage_stills(source, output, start, end, fps):
        info = _probe_or_none(output)
        if info is not None:
            return info
    raise VideoRejected("Не удалось декодировать видеодорожку до конца.")


def _transcode(command: list[str], output: Path) -> dict | None:
    output.unlink(missing_ok=True)
    try:
        encoded = subprocess.run(command, capture_output=True, timeout=240)
    except subprocess.TimeoutExpired:
        logger.warning("prepare_video transcode timed out")
        return None
    error = encoded.stderr.decode(errors="replace")
    if any(message in error for message in FATAL_ENCODE):
        raise RuntimeError("Worker could not encode the local video")
    info = _probe_or_none(output)
    if info is None:
        logger.warning("prepare_video decode failed: %s", error[-500:])
        return None
    if "+empty_moov" in command:
        return _remux(output) or info
    return info


def _indexed_for_opencv(path: Path) -> bool:
    """OpenCV может открыть ролик и перейти к последнему кадру."""
    import cv2

    cap = cv2.VideoCapture(str(path))
    try:
        if not cap.isOpened():
            return False
        count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        fps = cap.get(cv2.CAP_PROP_FPS)
        # Номер последнего кадра у OpenCV часто завышен, поэтому проверяем середину ролика.
        if count < 1 or not math.isfinite(fps) or fps <= 0 or not cap.read()[0]:
            return False
        if count < 8:
            return True
        cap.set(cv2.CAP_PROP_POS_FRAMES, count // 2)
        return bool(cap.read()[0])
    finally:
        cap.release()


def _repack_indexed(output: Path) -> bool:
    """Собирает обычный mp4, по которому следующие этапы могут перейти к любому кадру."""
    temp = output.with_suffix(".seek.mp4")
    temp.unlink(missing_ok=True)
    command = [
        "ffmpeg", "-nostdin", "-hide_banner", "-v", "error", "-y",
        *CONTAINERS, "-i", str(output),
        "-map", "0:v:0", "-an",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-f", "mp4", str(temp),
    ]
    try:
        result = subprocess.run(command, capture_output=True, timeout=240)
    except subprocess.TimeoutExpired:
        temp.unlink(missing_ok=True)
        return False
    if result.returncode or not _indexed_for_opencv(temp):
        logger.warning("prepare_video seekable repack failed: %s", result.stderr.decode(errors="replace")[-500:])
        temp.unlink(missing_ok=True)
        return False
    temp.replace(output)
    return True


def _remux(output: Path) -> dict | None:
    """Фрагментированный mp4 читается после обрыва. Обычный faststart нужен следующим стадиям."""
    temp = output.with_suffix(".fast.mp4")
    temp.unlink(missing_ok=True)
    command = [
        "ffmpeg", "-nostdin", "-hide_banner", "-v", "error", "-y",
        *CONTAINERS, "-i", str(output),
        "-map", "0:v:0", "-an", "-c", "copy",
        "-movflags", "+faststart", "-f", "mp4", str(temp),
    ]
    try:
        result = subprocess.run(command, capture_output=True, timeout=120)
    except subprocess.TimeoutExpired:
        temp.unlink(missing_ok=True)
        return None
    if result.returncode:
        temp.unlink(missing_ok=True)
        return None
    info = _probe_or_none(temp)
    if info is None:
        temp.unlink(missing_ok=True)
        return None
    temp.replace(output)
    return info


def _salvage_stills(
    source: Path,
    output: Path,
    start: float,
    end: float | None,
    fps: float | None,
) -> bool:
    """Кадры пишутся по одному: ошибка в конце ролика не выбрасывает уже декодированное."""
    output.unlink(missing_ok=True)
    with tempfile.TemporaryDirectory(prefix="beta-frames-") as folder:
        pattern = Path(folder).as_posix() + "/%04d.jpg"
        # Последний проход без fps: декодер отдаёт кадры даже когда метки времени пустые.
        dumps = (
            ("0:V:0", f"{SCALE},fps=30", True, 30.0),
            ("0:v:0", "fps=30", False, 30.0),
            ("0:V:0", None, False, fps if fps is not None else 30.0),
        )
        saved = 0
        rate = 30.0
        for video_map, filters, limit, dump_rate in dumps:
            saved = _dump_frames(source, pattern, start, end, video_map, filters, limit)
            rate = dump_rate
            if saved:
                break
        if not saved:
            logger.warning("prepare_video frame salvage found no frames")
            return False
        return _encode_stills(pattern, output, rate) and _probe_or_none(output) is not None


def _dump_frames(
    source: Path,
    pattern: str,
    start: float,
    end: float | None,
    video_map: str,
    filters: str | None,
    limit: bool,
) -> int:
    folder = Path(pattern).parent
    for old in folder.glob("*.jpg"):
        old.unlink(missing_ok=True)
    command = [
        "ffmpeg", "-nostdin", "-hide_banner", "-v", "error", "-y",
        "-ignore_editlist", "1",
        "-err_detect", "ignore_err",
        "-ec", "guess_mvs+deblock",
        *(["-ss", f"{start:.3f}"] if limit and start > 0.02 else []),
        *CONTAINERS, "-i", str(source),
        *(["-t", f"{end - start:.3f}"] if limit and end is not None else []),
        "-map", video_map, "-an", "-sn", "-dn",
        *(["-vf", filters] if filters else []),
        "-frames:v", "1801",
        "-q:v", "4",
        pattern,
    ]
    try:
        result = subprocess.run(command, capture_output=True, timeout=240)
    except subprocess.TimeoutExpired:
        logger.warning("prepare_video frame dump timed out")
        result = None
    else:
        error = result.stderr.decode(errors="replace")
        if any(message in error for message in FATAL_ENCODE):
            raise RuntimeError("Worker could not encode the local video")
    saved = len(list(folder.glob("*.jpg")))
    if result is not None and result.returncode and not saved:
        logger.warning("prepare_video frame dump failed: %s", error[-500:])
    return saved


def _encode_stills(pattern: str, output: Path, framerate: float) -> bool:
    command = [
        "ffmpeg", "-nostdin", "-hide_banner", "-v", "error", "-y",
        "-framerate", f"{framerate:.3f}", "-start_number", "1", "-i", pattern,
        "-an", "-vf", f"fps=30,{SCALE}",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-f", "mp4", str(output),
    ]
    try:
        result = subprocess.run(command, capture_output=True, timeout=240)
    except subprocess.TimeoutExpired:
        logger.warning("prepare_video still encode timed out")
        return False
    error = result.stderr.decode(errors="replace")
    if any(message in error for message in FATAL_ENCODE):
        raise RuntimeError("Worker could not encode the local video")
    if result.returncode:
        logger.warning("prepare_video still encode failed: %s", error[-500:])
        return False
    return True


def write_draft_samples(source: Path, target: Path) -> None:
    """A private draft's JPEG contains three vertically stacked frames, before the user trims it."""
    import cv2

    with capture(source, reject=True) as cap:
        info = video_info(cap)
        # Keep a small margin before EOF. Some containers overstate the last timestamp.
        count = info.frame_count
        indices = (0, count // 2, count - 1 - min(7, count // 10))
        frames = []
        for index in indices:
            try:
                frame = read_frame(cap, index)
            except RuntimeError:
                # The last GOP can be shorter than its index suggests.
                if index == 0:
                    raise
                frame = read_frame(cap, max(0, index - round(info.fps / 2)))
            frames.append(frame)

    if not cv2.imwrite(str(target), cv2.vconcat(frames), [cv2.IMWRITE_JPEG_QUALITY, 93]):
        raise OSError("Could not write video samples")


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
    count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    # Нормализованный ролик всегда 30 к/с. Нулевой счётчик бывает у фрагментированного mp4.
    if not math.isfinite(fps) or fps <= 0:
        fps = 30.0
    if count < 1:
        count = _count_frames(cap)
    
    if count < 1:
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

    if index < 0:
        raise RuntimeError(f"Could not decode normalized frame {index}")
    cap.set(cv2.CAP_PROP_POS_FRAMES, index)
    ok, frame = cap.read()
    # Переход по номеру кадра на части файлов не срабатывает, хотя последовательное чтение работает.
    if not ok or int(cap.get(cv2.CAP_PROP_POS_FRAMES) or 0) < index:
        cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
        frame = None
        for _ in range(index + 1):
            ok, frame = cap.read()
            if not ok:
                raise RuntimeError(f"Could not decode normalized frame {index}")
    
    return frame


def _count_frames(cap: cv2.VideoCapture) -> int:
    """Считает кадры чтением, не больше длины одной попытки."""
    import cv2

    position = cap.get(cv2.CAP_PROP_POS_FRAMES)
    cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
    count = 0
    while count < 1801 and cap.grab():
        count += 1
    cap.set(cv2.CAP_PROP_POS_FRAMES, position)
    return count


def weight(models_dir: Path, name: str) -> Path:
    path = models_dir / name
    
    if not path.is_file():
        raise FileNotFoundError(f"Missing worker model {name}")
    
    return path
