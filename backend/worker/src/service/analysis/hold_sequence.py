"""Сопоставление с зацепками и восстановление последовательности контактов каждой кисти и стопы"""

from dataclasses import dataclass

import cv2
import numpy as np
from scipy.ndimage import median_filter, uniform_filter1d
from scipy.spatial import cKDTree
from scipy.special import softmax

from service.analysis.models import (
    ContactFrame,
    ContactInterval,
    ContactTrack,
    Limb,
    LimbObservation,
    ordered_contact_events,
)
from service.video.models import CameraState, PoseTrack, SegmentedHold, WallMap

# Коэффициенты подобраны по записям пяти участников из выборки разработки The Way Up (см. отчёт об эксперименте)
# Порядок коэффициентов соответствует порядку признаков в матрице функции sequences
HAND_WEIGHTS = (
    0.8487535730239227, -0.33420940559134477, -0.47200474158144506, -1.716419907042702,
    2.5213768839017883, 0.11583412949551085, 0.07111210464484703, -3.3155979669685403,
    -3.0440727064818196, 2.7811554721800307, -0.6490001398589554, -1.956338928411731,
    4.225575508343598, 3.525177805945833, 1.7683197750818949, -0.573013299268468,
    0.5111628102121323, -0.13894697781797147,
)
HAND_INTERCEPT = -2.5188545332517767
FOOT_WEIGHTS = (
    -0.29069888145644174, -0.8237507626241929, 2.0999810959453504, -1.844278017243112,
    0.48566305723358455, -0.306922697376469, -0.1534317180360311, 0.17710093827687606,
    -4.457369098978826, 2.8482192061989364, -0.9653999591838397, -0.7638140884772154,
    3.7535715044433218, -1.3311519880516072, 0.3024761464178882, 1.6427459073602968,
    0.6327991596254404, 0.1537725430410718,
)
FOOT_INTERCEPT = -0.8328210341420732
LIMB_SEGMENTS: dict[Limb, tuple[int, int]] = {
    "leftHand": (19, 15),
    "rightHand": (20, 16),
    "leftFoot": (31, 29),
    "rightFoot": (32, 30),
}


@dataclass
class LimbScores:
    scores: np.ndarray
    valid: np.ndarray
    speeds: np.ndarray
    low_visibility: np.ndarray


def sequences(wall: WallMap, pose: PoseTrack) -> dict[Limb, LimbScores]:
    """Оценивает зацепки в каждом кадре. Нулевой столбец означает отсутствие контакта с зацепками карты"""
    dims = np.array([wall.video.width, wall.video.height])
    boxes = np.asarray([h.bbox_normalized for h in wall.holds], dtype=np.float32) * np.tile(dims, 2)
    centers = (boxes[:, :2] + boxes[:, 2:]) / 2
    extents = np.maximum(1, boxes[:, 2:] - boxes[:, :2])
    neighbors = cKDTree(centers)
    frames = pose.frames
    times = np.array([f.t for f in frames])
    # Для сопоставления нужны координаты x, y и видимость точки. Они есть в обоих форматах позы
    # Необязательное четвёртое поле presence показывает вероятность присутствия точки в кадре
    points = np.zeros((len(frames), 33, 3))
    low_visibility = np.ones((len(frames), 33), dtype=bool)
    seen = np.zeros(len(frames), dtype=bool)
    for i, frame in enumerate(frames):
        if frame.keypoints and frame.camera.state == CameraState.ALIGNED:
            seen[i] = True
            observed = np.asarray(frame.keypoints)
            points[i] = observed[:, :3]
            low_visibility[i] = observed[:, 2:].min(axis=1) < .5
    points[:, :, :2] *= dims
    step = np.median(np.diff(times)) if len(times) > 1 else 1 / pose.sample_fps
    hold_count = len(centers)
    confidence = np.array([h.confidence if h.confidence is not None else .5 for h in wall.holds])
    results = {}
    for limb, (tip, origin) in LIMB_SEGMENTS.items():
        foot = limb.endswith("Foot")
        valid = seen.copy()
        for j in (11, 12, 23, 24, tip, origin):
            valid &= ((points[:, j, :2] >= 0) & (points[:, j, :2] <= dims)).all(axis=1)
        scores = np.full((len(times), hold_count + 1), -100.0, dtype=np.float32)
        scores[:, 0] = 0
        speeds = np.zeros(len(times))
        weights, intercept = (FOOT_WEIGHTS, FOOT_INTERCEPT) if foot else (HAND_WEIGHTS, HAND_INTERCEPT)
        # Запускаем фильтры заново на каждом непрерывном участке, чтобы после потери позы
        # или смещения камеры движение до разрыва не влияло на оценку после него
        edges = np.flatnonzero(np.diff(np.r_[False, valid, False]))
        for start, end in edges.reshape(-1, 2):
            xy = points[start:end, :, :2]
            torso = np.linalg.norm((xy[:, 11] + xy[:, 12] - xy[:, 23] - xy[:, 24]) / 2, axis=1)
            torso = median_filter(torso, size=7).clip(12, 600)
            center = xy[:, tip] + .22 * (xy[:, tip] - xy[:, origin])
            if foot:
                center[:, 1] += .035 * torso
            smoothed = median_filter(center, size=(3, 1))
            average = uniform_filter1d(smoothed, max(1, round(.5 / step)), axis=0, mode="nearest")
            t = np.arange(end - start)
            radius = max(1, round(.2 / step))
            left, right = np.maximum(0, t - radius), np.minimum(len(t) - 1, t + radius)
            speed = np.linalg.norm(smoothed[right] - smoothed[left], axis=1) / torso
            speed /= np.maximum(times[start + right] - times[start + left], .01)
            speeds[start:end] = speed
            relative = (centers[None] - center[:, None]) / torso[:, None, None]
            size = extents[None] / torso[:, None, None]
            distance = np.linalg.norm(relative, axis=2)
            edge_distance = np.linalg.norm(np.maximum(np.abs(relative) - size / 2, 0), axis=2)
            dwell = uniform_filter1d(
                np.exp(-.5 * (edge_distance / .125) ** 2),
                max(1, round(.9 / step)),
                axis=0,
                mode="nearest",
            )
            candidates = neighbors.query(average, k=min(12, hold_count))[1].reshape(len(t), -1)
            row = t[:, None]
            dist = distance[row, candidates]
            dx, dy = relative[row, candidates].transpose(2, 0, 1)
            gap, support = edge_distance[row, candidates], dwell[row, candidates]
            w, h = size[row, candidates].transpose(2, 0, 1)
            velocity = np.broadcast_to(speed[:, None], candidates.shape)
            axis = xy[:, tip] - xy[:, origin]
            axis /= np.maximum(np.linalg.norm(axis, axis=1, keepdims=True), 1)
            perpendicular = np.abs(dx * axis[:, None, 1] - dy * axis[:, None, 0])
            near_two = np.partition(dist, min(1, dist.shape[1] - 1), axis=1)[:, :2]
            joint = (27 if foot else 15) + int(limb.startswith("right"))
            tip_distance = np.linalg.norm(centers[candidates] - xy[:, tip, None], axis=2) / torso[:, None]
            joint_distance = np.linalg.norm(centers[candidates] - xy[:, joint, None], axis=2) / torso[:, None]
            trend = uniform_filter1d(
                distance.clip(max=1),
                max(1, round(1 / step)),
                axis=0,
                mode="nearest",
            )
            visibility = np.broadcast_to(points[start:end, tip, 2, None], candidates.shape)
            jitter = np.linalg.norm(center - average, axis=1) / torso
            terms = [
                dist, dx if limb.startswith("right") else -dx, dy, np.abs(dx), np.abs(dy),
                gap, tip_distance, joint_distance, trend[row, candidates], support, velocity,
                visibility, w, h, confidence[candidates], near_two.max(axis=1)[:, None] - dist,
                np.broadcast_to(jitter[:, None], candidates.shape), perpendicular,
            ]
            features = np.stack(terms, axis=-1)
            values = np.clip(features, -4, 4) @ weights + intercept
            resting = np.minimum(support, np.exp(-.5 * velocity ** 2))
            values = np.maximum(values, 4 * (resting - .5))
            scores[start + row, candidates + 1] = np.clip(values, -18, 12)
        results[limb] = LimbScores(scores, valid, speeds, low_visibility[:, tip])
    return results


def color_prior(holds: list[SegmentedHold], tracks: dict[Limb, LimbScores]) -> np.ndarray:
    """При оценке цвета каждая зацепка даёт не более одного голоса от каждой кисти или стопы"""
    colors, groups = np.unique([h.color for h in holds], return_inverse=True)
    if len(colors) < 2:
        return np.zeros(len(holds))
    mass = np.zeros(len(holds))
    for track in tracks.values():
        occupancy = softmax(track.scores / .9, axis=1)[:, 1:].sum(axis=0)
        mass += 1 - np.exp(-occupancy / 10)
    votes = np.bincount(groups, weights=mass)
    frequency = np.bincount(groups)
    vote_share = (votes + 1) / (votes.sum() + len(colors))
    wall_share = (frequency + 1) / (len(holds) + len(colors))
    enrichment = vote_share / wall_share
    evidence = np.log(enrichment) * np.sqrt(votes.clip(1))
    evidence[colors == "unknown"] = -np.inf
    second, first = np.argsort(evidence)[-2:]
    if (
        not np.isfinite(evidence[first])
        or votes[first] < 2.5
        or enrichment[first] < 1.35
        or evidence[first] - evidence[second] < .6
    ):
        return np.zeros(len(holds))
    return np.where(groups == first, 1.8, np.where(colors[groups] == "unknown", -.5, -1.6))


def best_path(scores: np.ndarray, switch_cost: float = 18.0) -> np.ndarray:
    """Алгоритм Витерби с линейной сложностью и одинаковым штрафом за переход на любую другую зацепку"""
    count, states = scores.shape
    dp = np.zeros(states)
    back = np.empty((count, states), dtype=np.int32)
    ids = np.arange(states)
    for i, current in enumerate(scores):
        best = int(np.argmax(dp))
        switch = np.full(states, dp[best] - switch_cost)
        switch[0] = dp[best] - .7 * switch_cost
        origins = np.where(switch > dp, best, ids)
        via_none = dp[0] - .7 * switch_cost
        back[i] = np.where(via_none > np.maximum(switch, dp), 0, origins)
        dp = np.maximum(np.maximum(switch, dp), via_none) + current
    path = np.empty(count, int)
    state = int(np.argmax(dp))
    for i in range(count - 1, -1, -1):
        path[i], state = state, back[i, state]
    return path


def contacts(wall: WallMap, pose: PoseTrack) -> ContactTrack:
    """Возвращает наблюдения и предполагаемые контакты с привязкой ко времени нормализованного видео"""
    holds = wall.holds
    tracks = sequences(wall, pose)
    bonus = np.zeros(len(holds)) if wall.confirmed else color_prior(holds, tracks)
    dims = np.float32([wall.video.width, wall.video.height])
    polygons = [np.float32(h.polygon) * dims for h in holds]
    landmarks = [np.asarray(f.keypoints)[:, :2] * dims if f.keypoints else None for f in pose.frames]
    limbs_by_frame: list[dict[Limb, LimbObservation]] = [{} for _ in pose.frames]
    times = np.array([f.t for f in pose.frames] + [pose.video.duration_sec])
    intervals = np.diff(times)
    contacts_found = []
    for limb, track in tracks.items():
        scores = track.scores
        scores[:, 1:] += bonus - .4
        path = best_path(scores)
        path[~track.valid] = 0
        # Краткий сбой отслеживания может разбить непрерывный контакт с одной зацепкой
        # Объединяем его в одно событие и сохраняем исходные покадровые наблюдения для рекомендаций
        event_path = path.copy()
        edges = np.r_[0, np.flatnonzero(np.diff(path)) + 1, len(path)]
        for a, b in zip(edges[:-1], edges[1:]):
            if (
                a > 0 and b < len(path)
                and path[a] == 0 and path[a - 1] == path[b]
                and track.valid[a:b].all() and times[b] - times[a] <= 1.0 + 1e-6
            ):
                event_path[a:b] = path[b]
        edges = np.r_[0, np.flatnonzero(np.diff(event_path)) + 1, len(path)]
        for a, b in zip(edges[:-1], edges[1:]):
            state = event_path[a]
            if state == 0:
                continue
            # Быстрое движение мимо широкой зацепки исключаем из интервалов опоры
            if times[b] - times[a] < .55 or np.all(track.speeds[a:b] >= 1.0 - 1e-6):
                path[a:b] = 0
                continue
            hold = holds[state - 1].id
            # Для рекомендаций учитываем измеренную близость к контуру зацепки. Модель может
            # продолжить контакт, пока конечность скрыта, но в эти моменты прямого наблюдения нет
            support = np.zeros(b - a)
            side = int(limb.startswith("right"))
            indices = (31 + side,) if limb.endswith("Foot") else (15 + side, 19 + side)
            for t in range(a, b):
                if path[t] != state or scores[t, state] <= -.01:
                    continue
                xy = landmarks[t]
                torso = np.linalg.norm((xy[11] + xy[12] - xy[23] - xy[24]) / 2)
                radius = np.clip(.28 * torso, 4, 40)
                if any(
                    cv2.pointPolygonTest(polygons[state - 1], tuple(xy[j]), True) >= -radius
                    for j in indices
                ):
                    support[t - a] = intervals[t]
            duration = float(support.sum())
            contacts_found.append(
                ContactInterval(
                    limb=limb,
                    hold_id=hold,
                    start_sec=float(times[a]),
                    end_sec=float(times[b]),
                    observed_sec=duration,
                    low_visibility_sec=float(support @ track.low_visibility[a:b]),
                )
            )
        for i, state in enumerate(path):
            if state:
                observation = LimbObservation(
                    state="candidate",
                    hold_id=holds[state - 1].id,
                    low_visibility=bool(track.low_visibility[i]),
                )
            elif pose.frames[i].camera.state != CameraState.ALIGNED:
                observation = LimbObservation(state="mapUnavailable")
            elif not track.valid[i]:
                observation = LimbObservation(state="unknown")
            else:
                observation = LimbObservation(
                    state="moving" if track.speeds[i] >= 1.0 - 1e-6 else "noCandidate",
                    low_visibility=bool(track.low_visibility[i]),
                )
            limbs_by_frame[i][limb] = observation
    frames = [
        ContactFrame(t=frame.t, limbs=limbs)
        for frame, limbs in zip(pose.frames, limbs_by_frame, strict=True)
    ]
    return ContactTrack(frames=frames, events=ordered_contact_events(contacts_found))
