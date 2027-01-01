import pytest

from app.services.resume_rubric import validate_rubric_result


RESUME = (
    "Built REST APIs using Python and FastAPI.\n"
    "Worked as a backend development intern.\n"
    "Developed a PostgreSQL recruitment system."
)


def valid_result():
    return {
        "criteria": [
            {
                "criterion_id": "practical_skill_application",
                "rating": 4,
                "evidence": [
                    "Built REST APIs using Python and FastAPI."
                ],
            },
            {
                "criterion_id": "role_relevance",
                "rating": 3,
                "evidence": [
                    "Worked as a backend development intern."
                ],
            },
            {
                "criterion_id": (
                    "project_and_responsibility_relevance"
                ),
                "rating": 4,
                "evidence": [
                    "Developed a PostgreSQL recruitment system."
                ],
            },
        ],
    }


def test_valid_rubric():
    result = validate_rubric_result(
        valid_result(), RESUME
    )
    assert result["score"] == 91


def test_fabricated_evidence():
    result = valid_result()

    result["criteria"][0]["evidence"] = [
        "Managed a team of 50 engineers."
    ]

    with pytest.raises(ValueError):
        validate_rubric_result(result, RESUME)


def test_invalid_rating():
    result = valid_result()
    result["criteria"][0]["rating"] = 10

    with pytest.raises(ValueError):
        validate_rubric_result(result, RESUME)


def test_missing_criterion():
    result = valid_result()
    result["criteria"].pop()

    with pytest.raises(ValueError):
        validate_rubric_result(result, RESUME)


def test_positive_rating_without_evidence():
    result = valid_result()
    result["criteria"][0]["evidence"] = []

    with pytest.raises(ValueError):
        validate_rubric_result(result, RESUME)


def test_duplicate_criterion():
    result = valid_result()
    result["criteria"].append(
        result["criteria"][0]
    )

    with pytest.raises(ValueError):
        validate_rubric_result(result, RESUME)