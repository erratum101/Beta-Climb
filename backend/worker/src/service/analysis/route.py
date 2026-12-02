"""Определение цвета трассы по частоте его повторения в контактах с учётом цветов соседних зацепок"""

from collections import Counter
from math import hypot

from scipy.stats import poisson_binom

from service.analysis.models import ColorEvidence, ContactTrack, RouteResult
from service.video.models import HOLD_COLORS, SegmentedHold, VideoInfo, WallMap


def infer_route(wall: WallMap, contacts: ContactTrack) -> RouteResult:
    # В старых записях могли остаться только контакты на трассе, поэтому берём
    # гипотезу, полученную по всей стене до исключения остальных зацепок
    if contacts.route is not None:
        return contacts.route
    holds = {hold.id: hold for hold in wall.holds}
    first_seen: dict[str, float] = {}
    for event in contacts.events:
        hold_id = event.observations.hold_id
        first_seen[hold_id] = min(first_seen.get(hold_id, event.start_sec), event.start_sec)
    colors = Counter(holds[k].color for k in first_seen if holds[k].color != "unknown")
    # В каждой половине последовательности цвет должен встретиться хотя бы на двух разных зацепках
    candidates = _color_evidence(holds, first_seen, wall.video) if len(first_seen) >= 4 else {}
    passing = [color for color, evidence in candidates.items() if evidence.passes]
    selected = passing[0] if len(passing) == 1 else None
    return RouteResult(
        status="hypothesis" if selected else "unknown",
        color=selected,
        hold_ids=[k for k, hold in holds.items() if hold.color == selected],
        support_hold_ids=[k for k in first_seen if holds[k].color == selected],
        observed_hold_ids=sorted(first_seen),
        distinct_hold_color_counts=dict(colors),
        dominant_color_share=round(max(colors.values(), default=0) / max(1, len(first_seen)), 3),
        color_evidence=candidates,
        method="localColorRecurrence",
    )


def _color_evidence(
    holds: dict[str, SegmentedHold],
    first_seen: dict[str, float],
    video: VideoInfo,
) -> dict[str, ColorEvidence]:
    midpoint = (min(first_seen.values()) + max(first_seen.values())) / 2
    neighborhoods = []
    for hold_id, time in first_seen.items():
        center = holds[hold_id]

        def distance(other: SegmentedHold) -> float:
            # При сравнении нормализованных координат учитываем пропорции кадра
            if center.x is None or center.y is None or other.x is None or other.y is None:
                raise ValueError("Route colour comparison requires hold centers")
            return hypot((other.x - center.x) * video.width, (other.y - center.y) * video.height)

        nearby = sorted(holds.values(), key=distance)[:12]
        histogram = Counter(neighbor.color for neighbor in nearby)
        neighborhoods.append((center.color, int(time > midpoint), histogram, len(nearby)))

    evidence = {}
    for color in HOLD_COLORS:
        observed = [0, 0]
        expected = [0.0, 0.0]
        probabilities = []
        for actual, half, histogram, size in neighborhoods:
            chance = histogram[color] / size
            observed[half] += int(actual == color)
            expected[half] += chance
            probabilities.append(chance)
        count = sum(observed)
        if not count:
            continue
        # Оцениваем вероятность встретить цвет не реже, чем в наблюдениях, при случайном выборе соседних зацепок
        adjusted_tail = min(1.0, float(poisson_binom.sf(count - 1, probabilities)) * len(HOLD_COLORS))
        repeats = all(n >= 2 and n > baseline for n, baseline in zip(observed, expected, strict=True))
        evidence[color] = ColorEvidence(
            observed_by_half=(observed[0], observed[1]),
            expected_by_half=(round(expected[0], 3), round(expected[1], 3)),
            adjusted_null_tail=round(adjusted_tail, 5),
            passes=repeats and adjusted_tail <= 0.05,
        )
    return evidence
