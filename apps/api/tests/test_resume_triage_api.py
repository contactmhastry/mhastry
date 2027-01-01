from uuid import uuid4
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.core.config import settings
from app.core.database import SessionLocal
from app.models.entities import Application, Profile, Resume


def test_recruiter_triage_api():

    with TestClient(app) as client:

        # 1. Authenticate recruiter.

        login = client.post(
            "/api/v1/auth/login",
            json={
                "email": "recruiter@mastry.in",
                "password": "Demo@12345",
            },
        )

        assert login.status_code == 200, login.text

        headers = {
            "Authorization": (
                f"Bearer {login.json()['access_token']}"
            )
        }

        dashboard = client.get(
            "/api/v1/recruiter/dashboard",
            headers=headers,
        )

        assert dashboard.status_code == 200

        org_id = dashboard.json()["organization"]["id"]

        # 2. Create a test job.

        job = client.post(
            "/api/v1/recruiter/jobs",
            headers=headers,
            json={
                "title": "Backend Developer Test",
                "description": "Python FastAPI PostgreSQL Docker",
                "required_skills": [
                    "Python",
                    "FastAPI",
                    "PostgreSQL",
                    "Docker",
                ],
                "employment_type": "full_time",
                "work_mode": "remote",
                "publish_immediately": True,
            },
        )

        assert job.status_code == 201, job.text

        job_id = job.json()["id"]

        # 3. Create a fictional candidate and application.

        with SessionLocal() as db:

            candidate = Profile(
                full_name="Triage Test Candidate",
                email=f"triage-{uuid4().hex}@example.com",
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
                raw_text=(
                    "SUMMARY\nBackend developer\n"
                    "SKILLS\nPython, FastAPI, PostgreSQL, Docker\n"
                    "PROJECTS\nDeveloped backend APIs."
                ),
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
            db.commit()

            application_id = application.id

        endpoint = (
            f"/api/v1/recruiter/jobs/{job_id}/resume-triage"
        )

        # 4. Test deterministic scoring.

        response = client.post(
            endpoint,
            headers=headers,
            json={
                "shortlist_threshold": 80,
                "maybe_threshold": 55,
            },
        )

        assert response.status_code == 200, response.text

        result = response.json()
        candidate = result["candidates"][0]

        assert result["counts"]["shortlist"] == 1
        assert result["advisory_only"] is True
        assert candidate["score"] >= 80
        assert candidate["evidence"]

        assert candidate["scoring_mode"] == "deterministic"
        assert candidate["semantic_score"] is None

        original_score = candidate["score"]

        # 5. Test successful semantic scoring.
        # Mock all external embedding requests.

        with (
            patch.object(
                settings,
                "resume_semantic_enabled",
                True,
            ),
            patch.object(
                settings,
                "gemini_api_key",
                "mock-key",
            ),
            patch(
                "app.services.semantic_match.generate_embedding",
                side_effect=[
                    [1.0, 0.0],
                    [0.8, 0.6],
                ],
            ) as mock_embed,
        ):

            hybrid = client.post(
                endpoint,
                headers=headers,
                json={
                    "use_semantic": True,
                },
            )

            assert hybrid.status_code == 200, hybrid.text

            data = hybrid.json()
            candidate = data["candidates"][0]

            assert data["semantic_status"] == "completed"

            assert (
                candidate["scoring_mode"]
                == "hybrid_lexical_semantic"
            )

            assert candidate["semantic_score"] == 80

            expected_score = round(
                (
                    original_score * 40
                    + 80 * 25
                ) / 65
            )

            assert candidate["score"] == expected_score

            assert mock_embed.call_count == 2

        # 6. Test provider failure and safe fallback.

        with (
            patch.object(
                settings,
                "resume_semantic_enabled",
                True,
            ),
            patch.object(
                settings,
                "gemini_api_key",
                "mock-key",
            ),
            patch(
                "app.services.semantic_match.generate_embedding",
                side_effect=RuntimeError(
                    "Provider unavailable"
                ),
            ),
        ):

            fallback = client.post(
                endpoint,
                headers=headers,
                json={
                    "use_semantic": True,
                },
            )

            assert fallback.status_code == 200, fallback.text

            data = fallback.json()
            candidate = data["candidates"][0]

            assert (
                data["semantic_status"]
                == "provider_unavailable"
            )

            assert (
                candidate["scoring_mode"]
                == "deterministic"
            )

            assert candidate["semantic_score"] is None
            assert candidate["score"] == original_score

        # 7. Ensure screening never changes application status.

        with SessionLocal() as db:

            application = db.get(
                Application,
                application_id,
            )

            assert application.status == "submitted"