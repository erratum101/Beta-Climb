"""Отбор измерений по видео, привязка ссылок к измерениям и описание наблюдений для тренера"""

from dataclasses import dataclass
from math import ceil

from service.analysis.models import ContactEvent, HipCenter, MovementWindow, TimelineEvent
from service.feedback.models import AnchorObservation, JointChange, Measurement, Proximity


LIMBS = {
    "leftHand": "Левая кисть",
    "rightHand": "Правая кисть",
    "leftFoot": "Левая стопа",
    "rightFoot": "Правая стопа",
}

JOINTS = {
    "leftElbow": "левого локтя",
    "rightElbow": "правого локтя",
    "leftKnee": "левого колена",
    "rightKnee": "правого колена",
}


@dataclass(frozen=True)
class Evidence:
    event: TimelineEvent
    observation: AnchorObservation
    description: str


def measurements(event: TimelineEvent, known_holds: set[str]) -> dict[str, Measurement]:
    if isinstance(event, ContactEvent):
        contact = event.observations
        if contact.limb in LIMBS and contact.hold_id in known_holds and contact.observed_sec > 0:
            return {
                "proximity2d": Proximity(
                    limb=contact.limb,
                    hold_id=contact.hold_id,
                    observed_sec=contact.observed_sec,
                )
            }
        return {}

    if not isinstance(event, MovementWindow):
        return {}

    movement = event.observations
    minimum = max(2, ceil(movement.sample_count / 2))
    values: dict[str, Measurement] = {}
    hip = movement.hip_center_in_image
    
    if hip is not None and hip.visible_samples >= minimum:
        values["hipCenterInImage"] = hip

    for joint, angles in movement.joint_angles_2d_deg.items():
        if joint in JOINTS and angles.visible_samples >= minimum:
            values[f"jointAngles2dDeg.{joint}"] = JointChange(
                first=angles.first,
                last=angles.last,
                visible_samples=angles.visible_samples,
            )
    
    return values


def describe(field: str, value: Measurement) -> str:
    if isinstance(value, Proximity):
        seconds = f"{value.observed_sec:g}".replace(".", ",")
        return f"{LIMBS[value.limb]} на изображении была рядом с контуром зацепки в сумме {seconds} с."

    if isinstance(value, HipCenter):
        x0, y0 = value.first_xy
        x1, y1 = value.last_xy
        dx, dy = round((x1 - x0) * 100), round((y1 - y0) * 100)
        displacement = []
        
        if dx:
            displacement.append(f"{'вправо' if dx > 0 else 'влево'} на {abs(dx)}% ширины кадра")
        if dy:
            displacement.append(f"{'вниз' if dy > 0 else 'вверх'} на {abs(dy)}% высоты кадра")
        if not displacement:
            return (
                "На первом и последнем видимых кадрах центр таза находится "
                "почти в одной точке изображения."
            )
        
        movement = " и ".join(displacement)
        
        return f"От первого до последнего видимого кадра центр таза сместился {movement}."

    joint = JOINTS[field.split(".")[1]]
    
    return (
        f"На изображении угол {joint} составил {value.first}° в первом видимом кадре "
        f"и {value.last}° в последнем."
    )


def referenced_events(
    events: list[TimelineEvent],
    known_holds: set[str],
) -> tuple[list[dict[str, object]], dict[str, Evidence]]:
    """Совет опирается на измерения движения. Видимость и идентификаторы дают модели контекст"""
    timeline: list[dict[str, object]] = []
    references: dict[str, Evidence] = {}
    
    for event in events:
        if not event.usable_for_advice:
            timeline.append(event.model_dump(mode="json", by_alias=True, exclude_unset=True))
            continue

        measured = {}
        for field, value in measurements(event, known_holds).items():
            ref = f"{event.id}/{field}"
            description = describe(field, value)
            references[ref] = Evidence(event, AnchorObservation(field=field, value=value), description)
            measured[ref] = {
                "value": value.model_dump(mode="json", by_alias=True, exclude_unset=True),
                "visibleObservation": description,
            }

        prompt_event = event.model_dump(
            mode="json",
            by_alias=True,
            exclude_unset=True,
            exclude={"observations"},
        )
        
        prompt_event["context"] = event.observations.model_dump(
            mode="json",
            by_alias=True,
            exclude_unset=True,
            exclude={"hip_center_in_image", "joint_angles_2d_deg", "limb", "hold_id", "observed_sec"},
        )
        
        prompt_event["measurements"] = measured
        timeline.append(prompt_event)
    
    return timeline, references
