"""Отслеживание позы одного спортсмена и смещения камеры по кадрам нормализованного видео"""

from pathlib import Path

import cv2

from .camera import CameraReference
from .media import capture, read_frame, video_info, weight
from .models import NormalizedLandmark, PoseFrame, PoseTrack


def track_pose(source: Path, models_dir: Path, reference_sec: float = 0.0) -> PoseTrack:
    import mediapipe as mp

    options = mp.tasks.vision.PoseLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(
            model_asset_path=str(weight(models_dir, "pose_landmarker_heavy.task")),
            delegate=mp.tasks.BaseOptions.Delegate.CPU,
        ),
        running_mode=mp.tasks.vision.RunningMode.VIDEO,
        num_poses=1,
    )
    frames = []
    with (
        capture(source) as cap,
        mp.tasks.vision.PoseLandmarker.create_from_options(options) as pose,
    ):
        info = video_info(cap)
        reference = None
        if reference_sec > 0:
            index = min(round(reference_sec * info.fps), info.frame_count - 1)
            reference = CameraReference(read_frame(cap, index))
            cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
        
        for index in range(info.frame_count):
            ok, frame = cap.read()
            if not ok:
                raise RuntimeError("Normalized video ended early during pose tracking")
            if index % 3:
                continue
            if reference is None:
                reference = CameraReference(frame)
            camera = reference.assess(frame)
            seconds = index / info.fps
            image = mp.Image(
                image_format=mp.ImageFormat.SRGB,
                data=cv2.cvtColor(frame, cv2.COLOR_BGR2RGB),
            )
            result = pose.detect_for_video(image, round(seconds * 1000))
            landmarks = result.pose_landmarks[0] if result.pose_landmarks else []
            points = [
                NormalizedLandmark(
                    x=round(point.x, 5),
                    y=round(point.y, 5),
                    visibility=round(point.visibility, 4),
                    presence=round(point.presence, 4),
                )
                for point in landmarks
            ]
            frames.append(PoseFrame(t=round(seconds, 5), keypoints=points, camera=camera))
    
    return PoseTrack(video=info, sample_fps=10, frames=frames)
