"""Хронология эпизодов попытки по наблюдаемым движениям и контактам с зацепками"""

from collections import Counter
from math import ceil

import numpy as np

from service.analysis.models import (
    LIMB_LANDMARKS,
    AttemptSummary,
    ContactTrack,
    Coverage,
    EpisodeTimeline,
    HipCenter,
    Joint,
    JointAngles,
    MovementObservations,
    MovementWindow,
    RouteResult,
    landmark_visible,
)
from service.limitations import LimitationsMessage
from service.video.models import CameraState, PoseFrame, PoseTrack, WallMap


JOINT_LANDMARKS: dict[Joint, tuple[int, int, int]] = {
    "leftElbow": (11, 13, 15),
    "rightElbow": (12, 14, 16),
    "leftKnee": (23, 25, 27),
    "rightKnee": (24, 26, 28),
}


def _movement(
    frames: list[PoseFrame],
    dimensions: np.ndarray,
) -> tuple[dict[Joint, JointAngles], HipCenter | None]:
    angles = {joint: [] for joint in JOINT_LANDMARKS}
    hips = []
    for frame in frames:
        points = frame.keypoints
        if not points:
            continue
        if landmark_visible(points[23]) and landmark_visible(points[24]):
            hips.append((np.array(points[23][:2]) + points[24][:2]) / 2)
        coords = np.asarray(points)[:, :2] * dimensions
        for joint, (a, b, c) in JOINT_LANDMARKS.items():
            if not all(landmark_visible(points[i]) for i in (a, b, c)):
                continue
            v, w = coords[a] - coords[b], coords[c] - coords[b]
            norm = np.linalg.norm(v) * np.linalg.norm(w)
            if norm > 0:
                degrees = np.degrees(np.arccos(np.clip(np.dot(v, w) / norm, -1, 1)))
                angles[joint].append(degrees)
    joint_angles = {
        joint: JointAngles(
            first=round(float(series[0])),
            last=round(float(series[-1])),
            min=round(float(min(series))),
            median=round(float(np.median(series))),
            max=round(float(max(series))),
            visible_samples=len(series),
        )
        for joint, series in angles.items() if series
    }
    hip_center = None
    if hips:
        hip_center = HipCenter(
            first_xy=tuple(hips[0].round(4)),
            last_xy=tuple(hips[-1].round(4)),
            visible_samples=len(hips),
        )
    return joint_angles, hip_center


def _limitations(coverage: Coverage, route: RouteResult) -> list[str]:
    limitations: list[str] = []
    if coverage.wall_alignment_samples.get(CameraState.SHIFTED):
        limitations.append(LimitationsMessage.CAMERA_SHIFTED)
    if coverage.wall_alignment_samples.get(CameraState.UNVERIFIED):
        limitations.append(LimitationsMessage.WALL_ALIGNMENT_UNVERIFIED)
    if coverage.pose_samples < coverage.samples:
        limitations.append(LimitationsMessage.POSE_PARTIALLY_MISSING)
    if coverage.visible_torso_samples < coverage.pose_samples / 2:
        limitations.append(LimitationsMessage.NOT_ENOUGH_VISIBLE_TORSO_SAMPLES)
    if not coverage.hold_count:
        limitations.append(LimitationsMessage.NO_HOLDS_DETECTED)
    if not coverage.tentative_contacts:
        limitations.append(LimitationsMessage.NO_STABLE_CONTACTS)
    if route.status == "unknown":
        limitations.append(LimitationsMessage.ROUTE_UNKNOWN)
    return limitations


def find_episodes(
    wall: WallMap,
    pose: PoseTrack,
    contacts: ContactTrack,
    route: RouteResult,
) -> EpisodeTimeline:
    frames = pose.frames
    duration = pose.video.duration_sec
    dimensions = np.array([pose.video.width, pose.video.height])
    windows = []
    
    for index in range(ceil(duration / 3)):
        start, end = index * 3, min((index + 1) * 3, duration)
        selected = [f for f in frames if start <= f.t < end]
        matched = [f for f in contacts.frames if start <= f.t < end]
        active = [e for e in contacts.events if e.end_sec > start and e.start_sec < end]
        torso_samples = sum(
            bool(f.keypoints) and all(landmark_visible(f.keypoints[i]) for i in (11, 12, 23, 24))
            for f in selected
        )
        
        aligned = all(f.camera.state == CameraState.ALIGNED for f in selected)
        joint_angles, hip_center = _movement(selected, dimensions)
        
        observations = MovementObservations(
            sample_count=len(selected),
            pose_samples=sum(bool(f.keypoints) for f in selected),
            visible_torso_samples=torso_samples,
            wall_alignment_samples=dict(Counter(f.camera.state for f in selected)),
            limb_states={
                limb: dict(Counter(f.limbs[limb].state for f in matched))
                for limb in LIMB_LANDMARKS
            },
            contact_ids=[e.id for e in active],
            joint_angles_2d_deg=joint_angles,
        )
        
        if hip_center is not None:
            observations.hip_center_in_image = hip_center
        
        windows.append(
            MovementWindow(
                id=f"window-{index + 1}",
                type="movementWindow",
                usable_for_advice=torso_samples >= max(2, ceil(len(selected) / 2)),
                hold_ids=sorted({e.observations.hold_id for e in active}) if aligned else [],
                start_sec=start,
                end_sec=end,
                observations=observations,
            )
        )
    
    coverage = Coverage(
        samples=len(frames),
        sample_fps=pose.sample_fps,
        pose_samples=sum(bool(f.keypoints) for f in frames),
        visible_torso_samples=sum(w.observations.visible_torso_samples for w in windows),
        wall_alignment_samples=dict(Counter(f.camera.state for f in frames)),
        tentative_contacts=len(contacts.events),
        hold_count=len(wall.holds),
    )
    
    summary = AttemptSummary(
        id="attempt-summary",
        type="attemptSummary",
        usable_for_advice=False,
        hold_ids=[],
        start_sec=0,
        end_sec=duration,
        observations=coverage,
    )
    
    timeline = sorted([*windows, *contacts.events], key=lambda event: (event.start_sec, event.type))
    
    return EpisodeTimeline(
        schema_version=1,
        duration_sec=duration,
        video=pose.video,
        holds=wall.holds,
        events=[summary, *timeline],
        coverage=coverage,
        route=route,
        limitations=_limitations(coverage, route),
        interpretation=(
            "Контакты предполагаются по близости в 2D. Углы и координаты таза измерены в плоскости изображения. "
            "Положение тела вне кадра, нагрузка и захват не наблюдаются."
        ),
    )
