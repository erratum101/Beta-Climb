"""Поиск контактов кистей и стоп с зацепками, в том числе по старым картам с одними контурами"""

import cv2
import numpy as np

from service.analysis.models import (
    LIMB_LANDMARKS,
    ContactEvent,
    ContactFrame,
    ContactInterval,
    ContactTrack,
    LimbObservation,
    RouteResult,
    landmark_in_frame,
    landmark_visible,
    ordered_contact_events,
)
from service.analysis.route import infer_route
from service.video.models import CameraState, PoseFrame, PoseTrack, WallMap


# Пороги для поиска контактов подобраны по сохранённым позам из The Way Up (см. VERIFICATION.md)
REACH = 0.28          # радиус поиска зацепки в длинах торса
MAX_SPEED = 1.0       # порог движения кисти или стопы в длинах торса в секунду
MAX_GAP = 1.0         # допустимый перерыв в наблюдении одного контакта в секундах
MIN_CONTACT = 0.8     # минимальное время рядом с зацепкой в секундах для регистрации контакта


def _limb_observation(
    frames: list[PoseFrame],
    index: int,
    indices: tuple[int, ...],
    contours: dict[str, np.ndarray],
    dimensions: np.ndarray,
    previous: str | None,
    bounds: tuple[np.ndarray, np.ndarray, np.ndarray] | None,
) -> LimbObservation:
    """Для неподвижной кисти или стопы определяет видимость ключевых точек и находит ближайшую зацепку"""
    points = frames[index].keypoints
    observed = [np.array(points[i][:2]) * dimensions for i in indices if landmark_in_frame(points[i])]
    if not observed or not all(landmark_in_frame(points[i]) for i in (11, 12, 23, 24)):
        return LimbObservation(state="unknown")
    coords = np.asarray(points)[:, :2] * dimensions
    torso = float(np.linalg.norm(np.mean(coords[[11, 12]], axis=0) - np.mean(coords[[23, 24]], axis=0)))
    if torso <= 0:
        return LimbObservation(state="unknown")
    low = not any(landmark_visible(points[i]) for i in indices)
    before, after = frames[max(0, index - 2)], frames[min(len(frames) - 1, index + 2)]
    if before.keypoints and after.keypoints and after.t > before.t:
        landmark = indices[0]
        step = (np.array(after.keypoints[landmark][:2]) - before.keypoints[landmark][:2]) * dimensions
        if np.linalg.norm(step) / (after.t - before.t) / torso > MAX_SPEED:
            return LimbObservation(state="moving", low_visibility=low)
    radius = float(np.clip(torso * REACH, 4, 40))
    distances = []

    if bounds is None:
        candidates = contours
    else:
        ids, lower, upper = bounds
        points_px = np.asarray(observed)[:, None, :]
        nearby = ((points_px >= lower - radius) & (points_px <= upper + radius)).all(axis=2).any(axis=0)
        candidates = ids[nearby]
    for hold_id in candidates:
        contour = contours[hold_id]
        dist = min(
            max(0, -cv2.pointPolygonTest(contour, tuple(float(v) for v in point), True))
            for point in observed
        )
        if dist <= radius:
            distances.append((dist, hold_id))
    if not distances:
        return LimbObservation(state="noCandidate", low_visibility=low)
    distances.sort()
    chosen = distances[0]
    # Сохраняем контакт с прежней зацепкой при дрожании координат в сторону соседней
    kept = next((d for d in distances if d[1] == previous), None)
    
    if kept:
        chosen = kept
    
    elif len(distances) > 1 and distances[1][0] - distances[0][0] < 0.2 * radius:
        return LimbObservation(state="ambiguous", low_visibility=low)
    
    return LimbObservation(
        state="candidate",
        hold_id=chosen[1],
        distance_px=round(chosen[0], 2),
        low_visibility=low,
    )


def _contact_intervals(frames: list[ContactFrame], duration: float) -> list[ContactEvent]:
    intervals = []
    for limb in LIMB_LANDMARKS:
        active = None
        for i, frame in enumerate(frames):
            end = frames[i + 1].t if i + 1 < len(frames) else duration
            observation = frame.limbs[limb]
            hold = observation.hold_id
            if active and (
                observation.state == "mapUnavailable"
                or frame.t - active.end_sec > MAX_GAP + 1e-5
                or (hold is not None and hold != active.hold_id)
            ):
                intervals.append(active)
                active = None
            if hold is None:
                continue
            if active is None:
                active = ContactInterval(limb, hold, frame.t, end)
            active.end_sec = end
            active.observed_sec += end - frame.t
            active.low_visibility_sec += (end - frame.t) * bool(observation.low_visibility)
        if active:
            intervals.append(active)

    supported = [item for item in intervals if item.observed_sec >= MIN_CONTACT - 1e-5]
    return ordered_contact_events(supported)


def _decode(contours: dict[str, np.ndarray], pose: PoseTrack, dims: np.ndarray) -> ContactTrack:
    frames = []
    previous = dict.fromkeys(LIMB_LANDMARKS)
    bounds = None
    if contours:
        bounds = (
            np.array(list(contours), dtype=object),
            np.array([c.reshape(-1, 2).min(axis=0) for c in contours.values()], dtype=float),
            np.array([c.reshape(-1, 2).max(axis=0) for c in contours.values()], dtype=float),
        )
    for index, track in enumerate(pose.frames):
        if not contours or track.camera.state != CameraState.ALIGNED:
            limbs = {name: LimbObservation(state="mapUnavailable") for name in LIMB_LANDMARKS}
            previous = dict.fromkeys(LIMB_LANDMARKS)
        elif not track.keypoints:
            limbs = {name: LimbObservation(state="unknown") for name in LIMB_LANDMARKS}
        else:
            limbs = {
                name: _limb_observation(pose.frames, index, indices, contours, dims, previous[name], bounds)
                for name, indices in LIMB_LANDMARKS.items()
            }
            for name, observation in limbs.items():
                if observation.state == "moving":
                    previous[name] = None
                elif observation.hold_id is not None:
                    previous[name] = observation.hold_id
        frames.append(ContactFrame(t=track.t, limbs=limbs))
    return ContactTrack(frames=frames, events=_contact_intervals(frames, pose.video.duration_sec))


def match_contacts(wall: WallMap, pose: PoseTrack) -> ContactTrack:
    """Для каждой кисти и стопы определяет зацепку или отсутствие контакта в каждом отсчёте попытки"""
    if wall.holds and pose.frames and all(hold.bbox_normalized is not None for hold in wall.holds):
        from service.analysis.hold_sequence import contacts

        result = contacts(wall, pose)
        if wall.confirmed:
            colors = {hold.color for hold in wall.holds}
            result.route = RouteResult(
                status="confirmed", method="userSelection", hold_ids=[hold.id for hold in wall.holds],
                color=colors.pop() if len(colors) == 1 and "unknown" not in colors else None,
            )
            result.hold_scope = "route"
            return result
        # Декодер учитывает цвет при выборе контактов, а гипотезу о трассе оцениваем отдельно
        result.route = infer_route(wall, result)
        result.hold_scope = "all"
        return result

    # Для старых карт, где есть только контуры, сохраняем прежний порядок уточнения трассы
    dims = np.float32([wall.video.width, wall.video.height])
    contours = {hold.id: np.float32(hold.polygon) * dims for hold in wall.holds}
    result = _decode(contours, pose, dims)
    route = infer_route(wall, result)
    if route.status == "hypothesis":
        selected = set(route.hold_ids)
        route_contours = {key: contour for key, contour in contours.items() if key in selected}
        result = _decode(route_contours, pose, dims)
        result.hold_scope = "route"
    else:
        result.hold_scope = "all"
    result.route = route
    return result
