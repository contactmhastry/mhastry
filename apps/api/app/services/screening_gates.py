"""Opt-in, deterministic eligibility checks using submitted application answers.

This module does not change application status, read a live candidate profile,
or infer answers from a resume. Configuration uses existing custom questions.
"""
from __future__ import annotations

from dataclasses import dataclass
import math
import re
from typing import Any, Iterable, Literal

GateStatus = Literal["pass", "fail", "unknown"]
GateKind = Literal["work_authorization", "notice_period", "relevant_experience"]


@dataclass(frozen=True, slots=True)
class QuestionTemplate:
    question_text: str
    question_type: str
    unit: str | None = None


def screening_question_templates(country: str) -> dict[str, QuestionTemplate]:
    """Question text is explicit, stable and tied to the job location."""
    location = str(country or "").strip()
    templates = {
        "notice_period": QuestionTemplate(
            "How many calendar days would you need before you could start this role?",
            "number",
            "days",
        ),
        "relevant_experience": QuestionTemplate(
            "How many months of relevant experience do you have for this role, "
            "including relevant internships and projects?",
            "number",
            "months",
        ),
    }
    if location:
        templates["work_authorization"] = QuestionTemplate(
            f"Are you currently authorized to work for this role in {location}?",
            "yes_no",
        )
    return templates


@dataclass(frozen=True, slots=True)
class ScreeningGate:
    kind: GateKind
    question_id: str
    question_text: str
    threshold: int | None = None


def _get(row: Any, key: str) -> Any:
    if isinstance(row, dict):
        return row.get(key)
    return getattr(row, key, None)


def normalize_screening_gates(
    raw: Any,
    *,
    job_questions: Iterable[Any],
    country: str,
) -> tuple[ScreeningGate, ...]:
    """Validate a recruiter-selected list against this job's actual questions.

    Accepted rules:
      {"kind": "work_authorization", "question_id": "..."}
      {"kind": "notice_period", "question_id": "...", "threshold": 30}
      {"kind": "relevant_experience", "question_id": "...", "threshold": 12}

    No rules are enabled by default. Questions come from the verified job;
    do not pass questions belonging to other jobs.
    """
    if raw is None:
        return ()
    if not isinstance(raw, list) or len(raw) > 3:
        raise ValueError("Screening checks must be a list of at most three rules.")
    if not raw:
        return ()

    templates = screening_question_templates(country)
    questions = {str(_get(q, "id")): q for q in job_questions if _get(q, "id")}
    used: set[str] = set()
    used_questions: set[str] = set()
    gates: list[ScreeningGate] = []

    for rule in raw:
        if not isinstance(rule, dict) or set(rule) - {"kind", "question_id", "threshold"}:
            raise ValueError("Invalid screening check fields.")
        kind = rule.get("kind")
        if not isinstance(kind, str) or kind not in templates:
            raise ValueError("Unsupported screening check.")
        qid = rule.get("question_id")
        if not isinstance(qid, str) or not qid or qid != qid.strip() or len(qid) > 128:
            raise ValueError("A valid job question ID is required.")
        if kind in used or qid in used_questions:
            raise ValueError("Screening checks and their questions must be unique.")

        q = questions.get(qid)
        template = templates[kind]
        if (
            q is None
            or _get(q, "question_text") != template.question_text
            or _get(q, "question_type") != template.question_type
        ):
            raise ValueError("Screening check requires its matching question on this job.")

        threshold = rule.get("threshold")
        if kind == "work_authorization":
            if threshold is not None:
                raise ValueError("Work authorization does not use a numeric threshold.")
        elif kind == "notice_period":
            if type(threshold) is not int or not 0 <= threshold <= 3650:
                raise ValueError("Maximum notice period must be 0 to 3650 whole days.")
        elif kind == "relevant_experience":
            if type(threshold) is not int or not 1 <= threshold <= 1200:
                raise ValueError("Minimum relevant experience must be 1 to 1200 whole months.")

        gates.append(ScreeningGate(kind, qid, template.question_text, threshold))
        used.add(kind)
        used_questions.add(qid)

    return tuple(gates)


def _parse_yes_no(value: Any) -> bool | None:
    if type(value) is bool:
        return value
    if isinstance(value, str):
        answer = value.strip().casefold()
        if answer == "yes":
            return True
        if answer == "no":
            return False
    return None


def _parse_whole_number(value: Any, maximum: int) -> int | None:
    # bool is a subclass of int; reject it as a numeric answer.
    if type(value) is int:
        number = value
    elif type(value) is float:
        if not math.isfinite(value) or not value.is_integer():
            return None
        number = int(value)
    elif isinstance(value, str):
        cleaned = value.strip()
        # The current number question may store "12" or "12.0".
        # Do not parse units, approximate text, NaN/Inf, or arbitrary formulas.
        if len(cleaned) > 32 or not re.fullmatch(r"[0-9]+(?:\.0+)?", cleaned):
            return None
        number = int(cleaned.split(".", 1)[0])
    else:
        return None
    return number if 0 <= number <= maximum else None


def _submitted_value(
    gate: ScreeningGate,
    answers: Iterable[Any],
) -> bool | int | None:
    """Use only a unique ID match and the immutable question text snapshot."""
    rows = [a for a in answers if str(_get(a, "question_id") or "") == gate.question_id]
    if len(rows) != 1:
        return None
    row = rows[0]
    # Do not use mutable question text or legacy free-text answers as a fallback.
    if _get(row, "question_text_snapshot") != gate.question_text:
        return None

    raw_json = _get(row, "answer_json")
    raw_text = _get(row, "answer_text")
    values = [v for v in (raw_json, raw_text) if v is not None and v != ""]
    if not values:
        return None

    if gate.kind == "work_authorization":
        parsed = [_parse_yes_no(v) for v in values]
    else:
        maximum = 3650 if gate.kind == "notice_period" else 1200
        parsed = [_parse_whole_number(v, maximum) for v in values]

    # Conflicting representations or invalid inputs require human review.
    if any(v is None for v in parsed) or any(v != parsed[0] for v in parsed):
        return None
    return parsed[0]


def evaluate_screening_gates(
    gates: Iterable[ScreeningGate],
    application_answers: Iterable[Any],
) -> dict[str, Any]:
    """Report explicit pass/fail/unknown with a reason for every check.

    A failed check is advisory; callers must never update the application
    status based on this result. Missing data is not a failure.
    """
    answers = tuple(application_answers)
    checks: list[dict[str, Any]] = []

    for gate in gates:
        value = _submitted_value(gate, answers)
        if gate.kind == "work_authorization":
            label = "Work authorization"
            required = "Authorized to work for this role"
            if value is None:
                status: GateStatus = "unknown"
                reason = "Work authorization is missing, invalid, or unclear."
            elif value is True:
                status = "pass"
                reason = "Applicant reported authorization to work for this role."
            else:
                status = "fail"
                reason = "Applicant reported no current authorization to work for this role."
        elif gate.kind == "notice_period":
            label = "Availability to start"
            required = f"At most {gate.threshold} calendar days"
            if value is None:
                status = "unknown"
                reason = "Submitted availability is missing, invalid, or unclear."
            elif value <= gate.threshold:
                status = "pass"
                reason = f"Applicant reported {value} days; maximum is {gate.threshold} days."
            else:
                status = "fail"
                reason = f"Applicant reported {value} days; maximum is {gate.threshold} days."
        else:
            label = "Relevant experience"
            required = f"At least {gate.threshold} months"
            if value is None:
                status = "unknown"
                reason = "Submitted relevant experience is missing, invalid, or unclear."
            elif value >= gate.threshold:
                status = "pass"
                reason = f"Applicant reported {value} months; minimum is {gate.threshold} months."
            else:
                status = "fail"
                reason = f"Applicant reported {value} months; minimum is {gate.threshold} months."

        checks.append({
            "kind": gate.kind,
            "label": label,
            "question_id": gate.question_id,
            "status": status,
            "required": required,
            "submitted_value": value,
            "reason": reason,
        })

    # A known unmet requirement takes precedence, without hiding unknown checks.
    overall: GateStatus = (
        "fail" if any(check["status"] == "fail" for check in checks)
        else "unknown" if any(check["status"] == "unknown" for check in checks)
        else "pass"
    )
    return {
        "eligibility_status": overall,
        "eligibility_reasons": [check["reason"] for check in checks],
        "checks": checks,
    }
