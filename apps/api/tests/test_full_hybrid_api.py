"""Full hybrid triage tests: no external AI provider calls."""
import json
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.database import SessionLocal
from app.integrations.gemini import GeminiResult
from app.main import app
from app.models.entities import Application, Profile, Resume

RESUME = (
    "SUMMARY\nBackend developer\n"
    "SKILLS\nPython, FastAPI, PostgreSQL, Docker\n"
    "PROJECTS\nDeveloped backend APIs."
)


def _mock_rubric_response(fabricated=False):
    payload = {
        "criteria": [
            {
                "criterion_id": "practical_skill_application",
                "rating": 4,
                "evidence": ["Python, FastAPI, PostgreSQL, Docker"],
            },
            {
                "criterion_id": "role_relevance",
                "rating": 3,
                "evidence": ["Backend developer"],
            },
            {
                "criterion_id": "project_and_responsibility_relevance",
                "rating": 4,
                "evidence": [
                    "Managed 500 engineers." if fabricated else "Developed backend APIs."
                ],
            },
        ]
    }
    return GeminiResult(text=json.dumps(payload), model="mock")


def test_full_hybrid_and_consistent_batch_fallback():
    with TestClient(app) as client:
        login = client.post(
            "/api/v1/auth/login",
            json={"email": "recruiter@mastry.in", "password": "Demo@12345"},
        )
        assert login.status_code == 200, login.text
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        dashboard = client.get("/api/v1/recruiter/dashboard", headers=headers)
        assert dashboard.status_code == 200, dashboard.text
        org_id = dashboard.json()["organization"]["id"]

        job = client.post(
            "/api/v1/recruiter/jobs",
            headers=headers,
            json={
                "title": "Full Hybrid Test",
                "description": "Python FastAPI PostgreSQL Docker",
                "required_skills": ["Python", "FastAPI", "PostgreSQL", "Docker"],
                "employment_type": "full_time",
                "work_mode": "remote",
                "publish_immediately": True,
            },
        )
        assert job.status_code == 201, job.text
        job_id = job.json()["id"]

        application_ids = []
        with SessionLocal() as db:
            for index in range(2):
                candidate = Profile(
                    full_name=f"Hybrid Test Candidate {index}",
                    email=f"hybrid-{uuid4().hex}@example.com",
                    password_hash="not-used",
                    email_verified=True,
                    status="active",
                )
                db.add(candidate)
                db.flush()

                resume = Resume(
                    user_id=candidate.id,
                    title="Test Resume",
                    file_name="test.pdf",
                    file_type="application/pdf",
                    storage_path="test-resume",
                    raw_text=RESUME,
                )
                db.add(resume)
                db.flush()

                application = Application(
                    user_id=candidate.id,
                    job_id=job_id,
                    organization_id=org_id,
                    resume_id=resume.id,
                    idempotency_key=uuid4().hex,
                    status="submitted",
                )
                db.add(application)
                db.flush()
                application_ids.append(application.id)

            db.commit()

        endpoint = f"/api/v1/recruiter/jobs/{job_id}/resume-triage"
        request = {"use_semantic": True, "use_llm_rubric": True}

        # Full hybrid must use one job embedding and one embedding per resume.
        with (
            patch.object(settings, "resume_semantic_enabled", True),
            patch.object(settings, "resume_llm_enabled", True),
            patch.object(settings, "gemini_api_key", "mock-key"),
            patch(
                "app.services.semantic_match.generate_embedding",
                return_value=[1.0, 0.0],
            ) as embeddings,
            patch(
                "app.services.resume_rubric.gemini_generate",
                return_value=_mock_rubric_response(),
            ) as rubric,
        ):
            response = client.post(endpoint, headers=headers, json=request)
            assert response.status_code == 200, response.text
            data = response.json()
            assert data["semantic_status"] == "completed"
            assert data["rubric_status"] == "completed"
            assert data["scoring_version"] == "full-hybrid-v1"
            assert len(data["candidates"]) == 2
            assert embeddings.call_count == 3
            assert rubric.call_count == 2

            for row in data["candidates"]:
                assert row["scoring_mode"] == "full_hybrid"
                assert row["semantic_score"] == 100
                assert row["rubric_score"] == 91
                assert row["rubric_criteria"]
                expected = round(
                    row["deterministic_score"] * 0.40
                    + row["semantic_score"] * 0.25
                    + row["rubric_score"] * 0.35
                )
                assert row["score"] == expected

        # A fabricated quote for the second candidate must invalidate the
        # entire rubric stage, leaving both candidates in semantic mode.
        with (
            patch.object(settings, "resume_semantic_enabled", True),
            patch.object(settings, "resume_llm_enabled", True),
            patch.object(settings, "gemini_api_key", "mock-key"),
            patch(
                "app.services.semantic_match.generate_embedding",
                return_value=[1.0, 0.0],
            ),
            patch(
                "app.services.resume_rubric.gemini_generate",
                side_effect=[_mock_rubric_response(), _mock_rubric_response(fabricated=True)],
            ),
        ):
            response = client.post(endpoint, headers=headers, json=request)
            assert response.status_code == 200, response.text
            data = response.json()
            assert data["rubric_status"] == "provider_or_validation_failed"
            assert data["scoring_version"] == "lexical-semantic-v1"
            assert len(data["candidates"]) == 2

            for row in data["candidates"]:
                assert row["scoring_mode"] == "hybrid_lexical_semantic"
                assert row["rubric_score"] is None
                assert row["rubric_criteria"] == {}
                assert row["score"] == round(
                    (row["deterministic_score"] * 40 + 100 * 25) / 65
                )

        # Explicit opt-in and application lifecycle protections.
        response = client.post(endpoint, headers=headers, json={"use_llm_rubric": True})
        assert response.status_code == 422

        with SessionLocal() as db:
            for application_id in application_ids:
                assert db.get(Application, application_id).status == "submitted"
