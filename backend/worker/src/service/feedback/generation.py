"""Выбор эпизодов моделью тренера и привязка каждого совета к измерениям"""

import json
import re
from collections.abc import Mapping

from pydantic import ValidationError

from service.analysis.models import EpisodeTimeline
from service.feedback.evidence import Evidence, referenced_events
from service.feedback.models import (
    AthleteContext,
    CoachReply,
    Proximity,
    PublishedFeedback,
    PublishedMoment,
    PublishedSource,
    Suggestion,
)
from service.feedback.technique import CATALOG, COACH_PROMPT
from service.limitations import LimitationsMessage
from service.llm import ChatClient, ChatMessage


def _card(
    suggestion: Suggestion,
    index: int,
    references: dict[str, Evidence],
    holds: set[str],
    duration: float,
) -> PublishedMoment:
    if len(suggestion.principle_ids) > len(CATALOG.principles):
        raise ValueError("invalid_card")
    
    if any(ref not in references for ref in suggestion.evidence_refs):
        raise ValueError("unknown_evidence")
    
    evidence = [references[key] for key in dict.fromkeys(suggestion.evidence_refs)]
    anchor = evidence[0]
    start, end = anchor.event.start_sec, anchor.event.end_sec
    
    if not 0 <= start < end <= duration:
        raise ValueError("invalid_window")
    
    text = (suggestion.title, suggestion.problem, suggestion.action)
    internal_reference = r"https?://|www\.|\b(?:h\d+|(?:window|contact)-\d+|attempt-summary)\b"
    
    if any(re.search(internal_reference, part, re.I) for part in text):
        raise ValueError("technical_reference_in_text")
    
    principles = list(dict.fromkeys(suggestion.principle_ids))
    
    if any(key not in CATALOG.principles for key in principles):
        raise ValueError("unknown_principle")
    
    source_ids = dict.fromkeys(
        source for key in principles for source in CATALOG.principles[key].source_ids
    )
    sources = []
    
    for key in source_ids:
        source = CATALOG.sources[key]
        sources.append(
            PublishedSource(id=key, author=source.author, title=source.title, url=source.url)
        )

    # Подсветка зацепки должна быть обоснована наблюдениями на всём интервале карточки
    highlights = set()
    
    for item in evidence:
        event = item.event
        measurement = item.observation.value
        
        if (
            isinstance(measurement, Proximity)
            and event.start_sec <= start
            and event.end_sec >= end
            and measurement.observed_sec + 0.001 >= event.end_sec - event.start_sec
        ):
            highlights.add(measurement.hold_id)

    return PublishedMoment(
        id=f"moment-{index + 1}",
        category=suggestion.category,
        title=suggestion.title,
        time_sec=start,
        start_sec=start,
        end_sec=end,
        problem=suggestion.problem,
        happened=anchor.description,
        action=suggestion.action,
        primary=index == 0,
        hold_ids=sorted(highlights & holds),
        evidence_ids=list(dict.fromkeys(item.event.id for item in evidence)),
        anchor_observation=anchor.observation,
        principle_ids=principles,
        sources=sources,
    )


def _validate_cards(
    answer: str,
    references: dict[str, Evidence],
    holds: set[str],
    duration: float,
) -> tuple[list[PublishedMoment], list[str]]:
    fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", answer.strip(), re.DOTALL | re.IGNORECASE)
    try:
        response = CoachReply.model_validate_json(fenced.group(1) if fenced else answer)
    except ValidationError:
        return [], ["invalid_envelope"]

    cards, issues = [], []
    anchors = set()
    
    for raw in response.moments:
        try:
            suggestion = Suggestion.model_validate(raw)
            card = _card(suggestion, len(cards), references, holds, duration)
        except ValidationError:
            issues.append("invalid_card")
            continue
        except ValueError as error:
            issues.append(str(error))
            continue
        
        anchor = card.evidence_ids[0]
        
        if anchor in anchors or len(cards) >= 3:
            issues.append("redundant_card")
            continue
        
        anchors.add(anchor)
        cards.append(card)
    
    return cards, issues


async def build_feedback(
    timeline: EpisodeTimeline,
    profile: Mapping[str, object],
    client: ChatClient,
) -> PublishedFeedback:
    known_holds = {hold.id for hold in timeline.holds}
    events, references = referenced_events(timeline.events, known_holds)
    limitations = list(timeline.limitations)
    cards: list[PublishedMoment] = []
    
    if not references:
        limitations.append(LimitationsMessage.NOT_ENOUGH_VISIBLE_EVIDENCE)
    
    else:
        athlete = AthleteContext.from_profile(profile)
        
        context = {
            "durationSec": timeline.duration_sec,
            "holds": [
                hold.model_dump(
                    mode="json",
                    include={"id", "x", "y", "color"},
                    exclude_unset=True,
                )
                for hold in timeline.holds
            ],
            "route": timeline.route.model_dump(
                mode="json",
                by_alias=True,
                exclude_unset=True,
            ),
            "events": events,
            "limitations": timeline.limitations,
            "interpretation": timeline.interpretation,
            "athlete": athlete.model_dump(
                mode="json",
                by_alias=True,
                exclude_none=True,
            ),
            **CATALOG.model_dump(mode="json", by_alias=True),
            "exampleEvidenceRef": next(iter(references)),
        }
        
        messages: list[ChatMessage] = [
            {"role": "system", "content": COACH_PROMPT},
            {
                "role": "user",
                "content": json.dumps(context, ensure_ascii=False, separators=(",", ":")),
            },
        ]
        
        answer = await client.complete(messages)
        cards, issues = _validate_cards(
            answer,
            references,
            known_holds,
            timeline.duration_sec,
        )
        
        if issues and not cards:
            messages.append(
                {
                    "role": "user",
                    "content": json.dumps({"validationIssues": sorted(set(issues))}),
                }
            )
            
            answer = await client.complete(messages)
            cards, issues = _validate_cards(
                answer,
                references,
                known_holds,
                timeline.duration_sec,
            )
            
            if not cards:
                limitations.append(LimitationsMessage.NO_VERIFIED_ADVICE_AFTER_RETRY)
        
        if cards and issues:
            limitations.append(LimitationsMessage.SOME_SUGGESTIONS_REJECTED)

    return PublishedFeedback(
        duration_sec=timeline.duration_sec,
        holds=timeline.holds,
        route=timeline.route,
        moments=cards,
        primary_action=cards[0].action if cards else "",
        limitations=limitations,
    )
