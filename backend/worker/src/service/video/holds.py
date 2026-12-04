"""Поиск и сегментация зацепок на опорном изображении скалодрома"""

import logging
from pathlib import Path

import cv2
import numpy as np
from cv2.typing import MatLike

from .camera import CameraReference
from .media import capture, read_frame, video_info, weight
from .models import HOLD_COLORS, CameraState, DetectedHold, DetectionMap, SegmentedHold, WallMap

logger = logging.getLogger(__name__)


def background_frame(cap: cv2.VideoCapture, indices: list[int]) -> MatLike:
    """При повторном запуске собирает тот же фон для поиска и сегментации зацепок"""
    if len(indices) == 1:
        return read_frame(cap, indices[0])
    
    stack = np.stack([read_frame(cap, index) for index in indices])
    
    return np.median(stack, axis=0, overwrite_input=True).astype(np.uint8)


def detect_holds(source: Path, models_dir: Path) -> DetectionMap:
    import torch
    from torchvision.ops import nms
    from ultralytics import YOLO

    torch.set_num_threads(4)
    detector = YOLO(str(weight(models_dir, "holds.pt")))
    
    with capture(source) as cap:
        info = video_info(cap)
        reference = CameraReference(read_frame(cap, 0))
        indices = [0]
        samples = np.unique(np.linspace(0, info.frame_count - 1, 11).round().astype(int))
        
        for index in samples[1:]:
            try:
                sample = read_frame(cap, int(index))
            except RuntimeError:
                continue
            if reference.assess(sample).state == CameraState.ALIGNED:
                indices.append(int(index))
        
        frame = background_frame(cap, indices)
        
        objects = detector(
            frame,
            imgsz=1280,
            conf=0.25,
            max_det=600,
            device="cpu",
            verbose=False,
        )[0].boxes
        
        if objects is None or len(objects) == 0:
            return DetectionMap(video=info, detections=[], background_frames=indices)
        
        boxes, scores = objects.xyxy.cpu(), objects.conf.cpu()
    
    kept = nms(boxes, scores, 0.35).tolist()
    detections = [
        DetectedHold(
            bbox_px=boxes[index].tolist(),
            confidence=round(float(scores[index]), 4),
            frame=0,
        )
        for index in kept
    ]
    
    return DetectionMap(video=info, detections=detections, background_frames=indices)


def color_sample(frame_hsv: MatLike, polygon: np.ndarray) -> tuple[str, float]:
    x, y, width, height = cv2.boundingRect(polygon)
    crop = frame_hsv[y:y + height, x:x + width]
    mask = np.zeros(crop.shape[:2], dtype=np.uint8)
    cv2.fillPoly(mask, [polygon - [x, y]], 1)
    pixels = crop[mask.astype(bool)]
    if pixels.size == 0:
        return "unknown", 0.0
    hue, saturation, value = pixels.reshape(-1, 3).T
    
    # Шкала оттенков OpenCV от 0 до 179. У ахроматических и разноцветных зацепок цвет остаётся неизвестным
    labels = np.digitize(hue, [6, 18, 36, 84, 100, 131, 155, 172])
    labels[labels == 8] = 0
    bright = (saturation >= 65) & (value >= 45)
    counts = np.bincount(labels[bright], minlength=8)
    winner = int(np.argmax(counts))
    agreement = counts[winner] / len(pixels)
    color = HOLD_COLORS[winner] if agreement >= 0.45 else "unknown"
    
    return color, round(float(agreement), 3)


def _segmented_hold(
    hold_id: str,
    detection: DetectedHold,
    contour: np.ndarray,
    dimensions: np.ndarray,
    frame_hsv: MatLike,
) -> SegmentedHold | None:
    contour = np.clip(contour, [0, 0], dimensions - 1).astype(np.float32)
    
    if len(contour) < 3 or cv2.contourArea(contour) < 4:
        return None
    
    color, agreement = color_sample(frame_hsv, contour.round().astype(np.int32))
    center = cv2.moments(contour)
    if center["m00"] <= 0:
        return None
    cx = center["m10"] / center["m00"] / dimensions[0]
    cy = center["m01"] / center["m00"] / dimensions[1]
    box = np.clip(np.array(detection.bbox_px) / np.tile(dimensions, 2), 0, 1)
    
    return SegmentedHold(
        id=hold_id,
        x=round(float(cx), 5),
        y=round(float(cy), 5),
        bbox_normalized=box.round(5).tolist(),
        polygon=(contour / dimensions).astype(float).round(5).tolist(),
        color=color,
        color_agreement=agreement,
        confidence=detection.confidence,
    )


def _box_contour(detection: DetectedHold) -> np.ndarray:
    x1, y1, x2, y2 = detection.bbox_px
    return np.float32([[x1, y1], [x2, y1], [x2, y2], [x1, y2]])


def _mask_contours(segmenter, batch: list[DetectedHold]) -> list[np.ndarray | None]:
    """Маска на каждую рамку. Если модель вернула другой набор, рамка остаётся прямоугольником."""
    try:
        result = segmenter(bboxes=[list(item.bbox_px) for item in batch])[0]
    except Exception as exc:
        logger.warning("hold segmentation failed for %d boxes: %s", len(batch), type(exc).__name__)
        return [None] * len(batch)
    masks = None if result.masks is None else result.masks.xy
    if masks is not None and len(masks) == len(batch):
        return list(masks)
    if len(batch) == 1:
        return [masks[0]] if masks is not None and len(masks) else [None]
    contours = []
    for item in batch:
        contours.extend(_mask_contours(segmenter, [item]))
    return contours


def segment_holds(source: Path, detection: DetectionMap, models_dir: Path) -> WallMap:
    import torch
    from ultralytics.models.sam import Predictor

    if not detection.detections:
        return WallMap(video=detection.video, holds=[])

    torch.set_num_threads(1)
    segmenter = Predictor(
        overrides={
            "model": str(weight(models_dir, "mobile_sam.pt")),
            "task": "segment",
            "mode": "predict",
            "imgsz": 640,
            "device": "cpu",
            "verbose": False,
            "save": False,
        },
    )
    
    holds = []
    dimensions = np.float32([detection.video.width, detection.video.height])
    
    with capture(source) as cap:
        for index in sorted({item.frame for item in detection.detections}):
            # В старых результатах детекции для каждой рамки указан номер исходного кадра
            
            if detection.background_frames:
                frame = background_frame(cap, detection.background_frames)
            else:
                frame = read_frame(cap, index)
            
            frame_hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
            try:
                segmenter.set_image(frame)
            except Exception as exc:
                logger.warning("hold image embedding failed: %s", type(exc).__name__)
                segmenter = None
            selected = [item for item in detection.detections if item.frame == index]
            
            for offset in range(0, len(selected), 4):
                batch = selected[offset:offset + 4]
                contours = _mask_contours(segmenter, batch) if segmenter is not None else [None] * len(batch)
                for item, contour in zip(batch, contours, strict=True):
                    hold = _segmented_hold(
                        hold_id=f"h{len(holds) + 1}",
                        detection=item,
                        contour=contour if contour is not None and len(contour) >= 3 else _box_contour(item),
                        dimensions=dimensions,
                        frame_hsv=frame_hsv,
                    )
                    
                    if hold is not None:
                        holds.append(hold)
            
            if segmenter is not None:
                segmenter.reset_image()
    
    return WallMap(video=detection.video, holds=holds)
