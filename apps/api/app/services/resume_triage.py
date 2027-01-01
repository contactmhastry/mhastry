from typing import Any

from app.services.ats import calculate_job_match_score


def assign_bucket(
    score: int | None,
    eligibility_status: str,
    shortlist_threshold: int,
    maybe_threshold: int,
) -> str:

    if score is None:
        return "review_required"

    if eligibility_status == "fail":
        return "filtered_out"

    if eligibility_status != "pass":
        return "maybe"

    if score >= shortlist_threshold:
        return "shortlist"

    if score >= maybe_threshold:
        return "maybe"

    return "filtered_out"


def evaluate_candidate(
    resume_text: str,
    job: Any,
    student: Any = None,
    shortlist_threshold: int = 80,
    maybe_threshold: int = 55,
) -> dict[str, Any]:

    if not 0 <= maybe_threshold < shortlist_threshold <= 100:
        raise ValueError("Invalid screening thresholds.")

    result = calculate_job_match_score(
        resume_text=resume_text,
        job=job,
        student=student,
    )

    score = result["score"] if result["scorable"] else None

    bucket = assign_bucket(
        score,
        result["eligibility_status"],
        shortlist_threshold,
        maybe_threshold,
    )

    return {
        **result,
        "score": score,
        "deterministic_score": score,
        "semantic_score": None,
        "scoring_mode": "deterministic",
        "bucket": bucket,
        "shortlist_threshold": shortlist_threshold,
        "maybe_threshold": maybe_threshold,
        "requires_human_review": True,
    }


def blend_semantic_score(
    deterministic_score: int,
    semantic_score: int,
) -> int:

    if not 0 <= deterministic_score <= 100:
        raise ValueError("Invalid deterministic score.")

    if not 0 <= semantic_score <= 100:
        raise ValueError("Invalid semantic score.")

    return round(
        (
            deterministic_score * 40
            + semantic_score * 25
        ) / 65
    )
def calculate_hybrid_score(
    deterministic_score: int,
    semantic_score: int,
    rubric_score: int,
) -> int:

    scores = (
        deterministic_score,
        semantic_score,
        rubric_score,
    )

    for score in scores:
        if type(score) is not int or not 0 <= score <= 100:
            raise ValueError("Invalid hybrid scoring component.")

    return round(
        deterministic_score * 0.40
        + semantic_score * 0.25
        + rubric_score * 0.35
    )