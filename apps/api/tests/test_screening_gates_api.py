"""Recruiter screening gate integration; all provider calls are mocked."""
import json
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.database import SessionLocal
from app.integrations.gemini import GeminiResult
from app.main import app
from app.models.entities import Application, ApplicationAnswer, Profile, Resume
from app.services.screening_gates import screening_question_templates


RESUME = (
    "SUMMARY\nBackend developer\n"
    "SKILLS\nPython, FastAPI, PostgreSQL, Docker\n"
    "PROJECTS\nDeveloped backend APIs."
)


def test_screening_gates_across_modes():
    template = screening_question_templates("India")["notice_period"]
    with TestClient(app) as client:
        login = client.post("/api/v1/auth/login", json={
            "email": "recruiter@mastry.in", "password": "Demo@12345",
        })
        assert login.status_code == 200
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        dash = client.get("/api/v1/recruiter/dashboard", headers=headers)
        assert dash.status_code == 200
        org_id = dash.json()["organization"]["id"]

        job = client.post("/api/v1/recruiter/jobs", headers=headers, json={
            "title": "Screening Gate Integration Test",
            "description": "Python FastAPI PostgreSQL Docker",
            "required_skills": ["Python", "FastAPI", "PostgreSQL", "Docker"],
            "employment_type": "full_time",
            "work_mode": "remote",
            "country": "India",
            "publish_immediately": True,
            "custom_questions": [{
                "question_text": template.question_text,
                "question_type": template.question_type,
                "is_required": False,
            }],
        })
        assert job.status_code == 201, job.text
        job_id = job.json()["id"]
        options = client.get(
            f"/api/v1/recruiter/jobs/{job_id}/screening-options", headers=headers,
        )
        assert options.status_code == 200, options.text
        notice = next(item for item in options.json()["checks"] if item["kind"] == "notice_period")
        assert notice["question_text"] == template.question_text
        assert len(notice["question_ids"]) == 1
        qid = notice["question_ids"][0]

        ids = {}
        with SessionLocal() as db:
            for label, value in (("pass", 30), ("fail", 60), ("unknown", None)):
                profile = Profile(
                    full_name=f"Gate Fixture {label}",
                    email=f"gate-{uuid4().hex}@example.com",
                    password_hash="not-used", email_verified=True, status="active",
                )
                db.add(profile)
                db.flush()
                resume = Resume(
                    user_id=profile.id, title="Fixture resume", file_name="fixture.pdf",
                    file_type="application/pdf", storage_path="test-resume", raw_text=RESUME,
                )
                db.add(resume)
                db.flush()
                application = Application(
                    user_id=profile.id, job_id=job_id, organization_id=org_id,
                    resume_id=resume.id, idempotency_key=uuid4().hex, status="submitted",
                )
                db.add(application)
                db.flush()
                ids[label] = application.id
                if value is not None:
                    db.add(ApplicationAnswer(
                        application_id=application.id, question_id=qid,
                        question_text=template.question_text,
                        question_text_snapshot=template.question_text,
                        answer_text=str(value), answer_json=str(value),
                    ))
            db.commit()

        endpoint = f"/api/v1/recruiter/jobs/{job_id}/resume-triage"
        rules = [{"kind": "notice_period", "question_id": qid, "threshold": 30}]

        def assert_gate_results(response):
            assert response.status_code == 200, response.text
            data = response.json()
            assert data["screening_gates"] == rules
            assert data["advisory_only"] is True
            rows = {row["application_id"]: row for row in data["candidates"]}
            assert len(rows) == 3
            for label, expected_bucket in (
                ("pass", "shortlist"),
                ("fail", "filtered_out"),
                ("unknown", "review_required"),
            ):
                row = rows[ids[label]]
                assert row["score"] is not None and row["score"] >= 80
                assert row["bucket"] == expected_bucket
                assert row["eligibility_status"] == label
                assert row["screening_gate_status"] == label
                assert row["screening_checks"][0]["status"] == label
                assert row["screening_checks"][0]["question_id"] == qid
                assert row["application_status"] == "submitted"
            return data

        baseline = client.post(endpoint, headers=headers, json={})
        assert baseline.status_code == 200, baseline.text
        assert baseline.json()["screening_gates"] == []
        assert baseline.json()["counts"]["shortlist"] == 3

        data = assert_gate_results(client.post(endpoint, headers=headers, json={
            "screening_gates": rules,
        }))
        assert data["scoring_version"] == "deterministic-v1"

        # High scores must not overwrite eligibility grouping in hybrid modes.
        mock_rubric = GeminiResult(text=json.dumps({"criteria": [
            {"criterion_id": "practical_skill_application", "rating": 4, "evidence": ["Python, FastAPI, PostgreSQL, Docker"]},
            {"criterion_id": "role_relevance", "rating": 3, "evidence": ["Backend developer"]},
            {"criterion_id": "project_and_responsibility_relevance", "rating": 4, "evidence": ["Developed backend APIs."]},
        ]}), model="mock")

        with (
            patch.object(settings, "resume_semantic_enabled", True),
            patch.object(settings, "resume_llm_enabled", True),
            patch.object(settings, "gemini_api_key", "mock-key"),
            patch("app.services.semantic_match.generate_embedding", return_value=[1.0, 0.0]),
            patch("app.services.resume_rubric.gemini_generate", return_value=mock_rubric),
        ):
            data = assert_gate_results(client.post(endpoint, headers=headers, json={
                "screening_gates": rules,
                "use_semantic": True,
            }))
            assert data["scoring_version"] == "lexical-semantic-v1"
            data = assert_gate_results(client.post(endpoint, headers=headers, json={
                "screening_gates": rules,
                "use_semantic": True,
                "use_llm_rubric": True,
            }))
            assert data["scoring_version"] == "full-hybrid-v1"

        invalid = client.post(endpoint, headers=headers, json={
            "screening_gates": [{"kind": "notice_period", "question_id": str(uuid4()), "threshold": 30}]
        })
        assert invalid.status_code == 422

        student = client.post("/api/v1/auth/login", json={
            "email": "student@mastry.in", "password": "Demo@12345",
        })
        assert student.status_code == 200
        student_headers = {"Authorization": f"Bearer {student.json()['access_token']}"}
        assert client.get(f"/api/v1/recruiter/jobs/{job_id}/screening-options", headers=student_headers).status_code == 403

        with SessionLocal() as db:
            for application_id in ids.values():
                assert db.get(Application, application_id).status == "submitted"
