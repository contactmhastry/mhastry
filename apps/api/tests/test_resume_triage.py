from types import SimpleNamespace

from app.services.resume_triage import evaluate_candidate


def test_resume_triage_buckets():

    job = SimpleNamespace(
        title="Backend Developer",
        description="Python FastAPI PostgreSQL Docker",
        skills=[
            SimpleNamespace(
                skill_name=skill,
                is_required=True,
            )
            for skill in [
                "Python",
                "FastAPI",
                "PostgreSQL",
                "Docker",
            ]
        ],
        graduation_years=[],
        eligibility_rules={},
    )

    strong_resume = """
SUMMARY
Backend developer
SKILLS
Python, FastAPI, PostgreSQL, Docker
PROJECTS
Developed backend services using REST APIs.
"""

    average_resume = """
SUMMARY
Backend developer
SKILLS
Python, FastAPI, PostgreSQL
PROJECTS
Developed web applications.
"""

    weak_resume = """
SUMMARY
Graphic designer
SKILLS
Photoshop, Illustrator
PROJECTS
Created branding and marketing designs.
"""

    invalid_resume = """
Invoice for construction materials.
Payment due within thirty days.
"""

    cases = [
        (strong_resume, "shortlist"),
        (average_resume, "maybe"),
        (weak_resume, "filtered_out"),
        (invalid_resume, "review_required"),
    ]

    for resume, expected_bucket in cases:
        result = evaluate_candidate(resume, job)

        assert result["bucket"] == expected_bucket

        if expected_bucket == "review_required":
            assert result["score"] is None