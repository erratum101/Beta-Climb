"""Оценка смещения кадра относительно исходной карты стены в координатах изображения"""

import cv2
import numpy as np
from cv2.typing import MatLike

from .models import CameraAssessment, CameraState


class CameraReference:
    """Сравнивает каждый кадр с картой стены, построенной по первому кадру"""

    def __init__(self, frame: MatLike) -> None:
        self.detector = cv2.ORB_create(nfeatures=1100)
        height, width = frame.shape[:2]
        scale = min(1, 640 / max(height, width))
        self.size = (max(2, round(width * scale)), max(2, round(height * scale)))
        self.points, self.descriptors = self.describe(frame)

    def describe(self, frame: MatLike):
        gray = cv2.cvtColor(cv2.resize(frame, self.size), cv2.COLOR_BGR2GRAY)
        
        return self.detector.detectAndCompute(gray, None)

    def assess(self, frame: MatLike) -> CameraAssessment:
        points, descriptors = self.describe(frame)
        unknown = CameraAssessment(state=CameraState.UNVERIFIED, displacement_ratio=None)
        
        if self.descriptors is None or descriptors is None or len(descriptors) < 2:
            return unknown
        
        pairs = cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(self.descriptors, descriptors, k=2)
        # У части точек находится только один сосед. Распаковка пары тогда обрывает весь этап зацепок.
        matches = []
        for pair in pairs:
            if len(pair) < 2:
                continue
            first, second = pair
            if first.distance < 0.75 * second.distance:
                matches.append(first)
        
        if len(matches) < 12:
            return unknown
        
        reference = np.float32([self.points[match.queryIdx].pt for match in matches])
        current = np.float32([points[match.trainIdx].pt for match in matches])
        transform, mask = cv2.estimateAffinePartial2D(
            reference,
            current,
            method=cv2.RANSAC,
            ransacReprojThreshold=2.5,
        )
        
        if transform is None:
            return unknown
        
        inliers = reference[mask.ravel() == 1]
        width, height = self.size
        
        # По точкам на одной конечности или зацепке нельзя судить о совмещении всей стены
        if len(inliers) < 10 or min(np.ptp(inliers, axis=0) / [width, height]) < 0.3:
            return unknown
        
        corners = np.float32([[0, 0], [width, 0], [0, height], [width, height]])
        delta = cv2.transform(corners[None], transform)[0] - corners
        ratio = float(np.max(np.linalg.norm(delta, axis=1)) / np.hypot(width, height))
        
        return CameraAssessment(
            state=CameraState.ALIGNED if ratio <= 0.02 else CameraState.SHIFTED,
            displacement_ratio=round(ratio, 4),
        )
