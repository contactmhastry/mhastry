"""Manual accuracy probe on fictional resumes, with optional real Gemini calls.

Run from repository root:
    python apps/api/scripts/check_resume_screening.py --live
This is deliberately not a pytest test and never reads real candidate records.
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[3]

JOB = {
    "title": "Full-Stack Developer Calibration",
    "description": (
        "Build React and TypeScript interfaces and Python FastAPI endpoints. "
        "Design SQL queries, integrate APIs, validate requests, write tests, "
        "and maintain a full-stack application."
    ),
    "required_skills": ["React", "TypeScript", "Python", "FastAPI", "SQL"],
    "employment_type": "full_time",
    "work_mode": "remote",
    "graduation_years": [],
    "eligibility_rules": {},
    "publish_immediately": True,
}

# Names and experience are invented for this probe only.
FIXTURES = {
    "Relevant": """SUMMARY
Full-stack developer building web applications.
SKILLS
React, TypeScript, Python, FastAPI, SQL, Git
EXPERIENCE
Software intern, fictional Demo Lab, 2025-2026
Built React and TypeScript forms and integrated them with Python FastAPI endpoints.
Designed SQL queries and validated incoming API requests.
Wrote tests for API responses and maintained a full-stack application.
PROJECTS
- Inventory dashboard: implemented React components, FastAPI authentication and SQL queries.
EDUCATION
Bachelor of Computer Science, fictional Demo College, 2026
""",
    "Partial": """SUMMARY
Python developer with backend coursework.
SKILLS
Python, SQL, Git
PROJECTS
- Library inventory: built Python scripts to import records and query SQL tables.
- CSV cleaner: wrote validation tests and documented installation.
EDUCATION
Bachelor of Computer Science, fictional Demo College, 2026
""",
    "Unrelated": """SUMMARY
Retail operations and customer service professional.
SKILLS
Customer support, communication, inventory counting, shift scheduling
EXPERIENCE
Store assistant, fictional Demo Retail, 2025-2026
Helped customers, prepared shelf displays and reconciled stock counts.
PROJECTS
- Coordinated weekly stock counts and documented customer feedback.
EDUCATION
Diploma in Retail Operations, fictional Demo College, 2026
""",
    "Keyword-only": """SUMMARY
Seeking an entry-level developer position.
SKILLS
React, TypeScript, Python, FastAPI, SQL
React, TypeScript, Python, FastAPI, SQL
React, TypeScript, Python, FastAPI, SQL
PROJECTS
- No completed software projects to list.
EXPERIENCE
No professional software development experience to list.
EDUCATION
Bachelor of Science, fictional Demo College, 2026
""",
    "Invalid legacy file": """Weekly supermarket opening hours.
The grocery store opens each morning. The fresh produce department
restocks apples and oranges. Customers may collect a printed receipt.
""",
}


def run(live: bool, directory: Path) -> int:
    # Reuse the project's test bootstrap, then override its temporary storage.
    # Only Gemini may be enabled, and only for the explicit manual live run.
    runpy.run_path(str(ROOT / "apps/api/tests/conftest.py"))
    os.environ.update({
        "DATABASE_URL": f"sqlite:///{(directory / 'calibration.db').as_posix()}",
        "UPLOAD_DIR": str(directory / "uploads"),
        "DIRECT_URL": "",
        "DATABASE_READ_REPLICA_URL": "",
        "MONGODB_URI": "",
        "REDIS_URL": "",
        "LLM_BASE_URL": "",
        "LLM_API_KEY": "",
        "SELF_HOSTED_LLM_BASE_URL": "",
        "SELF_HOSTED_LLM_API_KEY": "",
        "GROQ_API_KEY": "",
        "COHERE_API_KEY": "",
        "RESUME_SEMANTIC_ENABLED": str(live).lower(),
        "RESUME_LLM_ENABLED": str(live).lower(),
    })
    if live:
        # Allow settings to load the existing root .env key, without printing it.
        os.environ.pop("GEMINI_API_KEY", None)
    else:
        os.environ["GEMINI_API_KEY"] = ""

    sys.path.insert(0, str(ROOT / "apps/api"))
    from fastapi.testclient import TestClient
    from app.core.config import settings
    from app.core.database import SessionLocal, engine
    from app.main import app
    from app.models.entities import Application, Profile, Resume
    import fitz

    if not settings.database_url.startswith("sqlite:///") or engine.url.get_backend_name() != "sqlite":
        raise RuntimeError("Refusing to run against a non-SQLite database.")
    if settings.mongodb_uri or settings.supabase_url or settings.enable_background_reminders:
        raise RuntimeError("Refusing to run with live storage or background reminders.")
    if live and not (settings.gemini_api_key.strip() and settings.resume_semantic_enabled and settings.resume_llm_enabled):
        raise RuntimeError("Gemini setup missing. Check root .env and screening settings.")

    def request_json(client, method, path, expected=200, **kwargs):
        res = client.request(method, path, **kwargs)
        if res.status_code != expected:
            raise RuntimeError(f"{method} {path}: HTTP {res.status_code}, expected {expected}")
        return res.json()

    def login(client, email):
        data = request_json(client, "POST", "/api/v1/auth/login", json={
            "email": email, "password": "Demo@12345",
        })
        return {"Authorization": f"Bearer {data['access_token']}"}

    issues: list[str] = []

    def check(condition, label):
        print(f"{'PASS' if condition else 'REVIEW'}: {label}")
        if not condition:
            issues.append(label)

    def score_text(value):
        return "-" if value is None else str(value)

    try:
        with TestClient(app) as client:
            recruiter = login(client, "recruiter@mastry.in")
            student = login(client, "student@mastry.in")
            dashboard = request_json(client, "GET", "/api/v1/recruiter/dashboard", headers=recruiter)
            org_id = dashboard["organization"]["id"]
            job = request_json(client, "POST", "/api/v1/recruiter/jobs", expected=201,
                               headers=recruiter, json=JOB)
            job_id = job["id"]

            # Exercise the actual PDF upload endpoint with a non-resume document.
            with fitz.open() as document:
                page = document.new_page()
                page.insert_text((72, 72), FIXTURES["Invalid legacy file"])
                pdf_bytes = document.tobytes()
            invalid = client.post(
                "/api/v1/resumes/upload", headers=student,
                files={"file": ("store-notice.pdf", pdf_bytes, "application/pdf")},
            )
            check(invalid.status_code == 422, f"Non-resume PDF upload rejected (HTTP {invalid.status_code})")

            # Inject synthetic parsed records so all comparisons use one job.
            # The invalid record simulates a legacy document previously stored.
            ids = {}
            with SessionLocal() as db:
                for label, resume_text in FIXTURES.items():
                    candidate = Profile(
                        full_name=f"Calibration {label}",
                        email=f"calibration-{uuid4().hex}@example.com",
                        password_hash="not-used",
                        email_verified=True,
                        status="active",
                    )
                    db.add(candidate)
                    db.flush()
                    resume = Resume(
                        user_id=candidate.id,
                        title="Fictional calibration resume",
                        file_name="fixture.pdf",
                        file_type="application/pdf",
                        storage_path="synthetic-not-a-real-file",
                        raw_text=resume_text,
                    )
                    db.add(resume)
                    db.flush()
                    application = Application(
                        user_id=candidate.id, organization_id=org_id, job_id=job_id,
                        resume_id=resume.id, status="submitted",
                        idempotency_key=uuid4().hex,
                    )
                    db.add(application)
                    db.flush()
                    ids[label] = application.id
                db.commit()

            path = f"/api/v1/recruiter/jobs/{job_id}/resume-triage"
            quick = request_json(client, "POST", path, headers=recruiter, json={
                "use_semantic": False, "use_llm_rubric": False,
            })
            full = request_json(client, "POST", path, headers=recruiter, json={
                "use_semantic": True, "use_llm_rubric": True,
            }) if live else quick

            print("\n=== SCREENING CALIBRATION ===")
            print(f"Scoring version: {full['scoring_version']}")
            print(f"Experience review: {full['semantic_status']}")
            print(f"Detailed assessment: {full['rubric_status']}")
            print(f"{'Fixture':<22} {'Quick':>5} {'Semantic':>8} {'Rubric':>7} {'Final':>6}  Bucket")
            print("-" * 78)
            q = {c["application_id"]: c for c in quick["candidates"]}
            f = {c["application_id"]: c for c in full["candidates"]}
            if set(q) != set(ids.values()) or set(f) != set(ids.values()):
                raise RuntimeError("Screening response did not contain all five fixtures.")
            rows = {label: f[aid] for label, aid in ids.items()}
            for label, aid in ids.items():
                row = f[aid]
                print(f"{label:<22} {score_text(q[aid]['score']):>5} "
                      f"{score_text(row['semantic_score']):>8} "
                      f"{score_text(row['rubric_score']):>7} "
                      f"{score_text(row['score']):>6}  {row['bucket']}")

            check(q[ids["Invalid legacy file"]]["score"] is None
                  and rows["Invalid legacy file"]["score"] is None
                  and rows["Invalid legacy file"]["bucket"] == "review_required",
                  "Invalid legacy document remains unscored and reviewable")
            check(quick["advisory_only"] is True and full["advisory_only"] is True,
                  "Screening is advisory")
            with SessionLocal() as db:
                check(all(db.get(Application, aid).status == "submitted" for aid in ids.values()),
                      "Application statuses unchanged")

            if live and full["scoring_version"] != "full-hybrid-v1":
                print("INCONCLUSIVE: full hybrid did not complete. Review provider status above.")
                return 2

            scores = {name: rows[name]["score"] for name in FIXTURES if name != "Invalid legacy file"}
            check(all(value is not None for value in scores.values()), "All fictional resumes scored")
            if all(value is not None for value in scores.values()):
                check(scores["Relevant"] > scores["Partial"] > scores["Unrelated"],
                      "Relevant > partial > unrelated (same job)")
                if live:
                    check(scores["Relevant"] > scores["Keyword-only"],
                          "Demonstrated experience ranks above repeated keywords")
                    r = rows["Relevant"]["rubric_score"]
                    k = rows["Keyword-only"]["rubric_score"]
                    check(r is not None and k is not None and r > k,
                          "AI assessment distinguishes demonstrated work from keywords")
                    check(all(
                        row["score"] == round(row["deterministic_score"] * .4
                                             + row["semantic_score"] * .25
                                             + row["rubric_score"] * .35)
                        for name, row in rows.items() if name != "Invalid legacy file"
                    ), "Hybrid score uses intended weights")
            print("\nRESULT:", "CALIBRATION CHECKS PASSED" if not issues else "REVIEW REQUIRED")
            print("This is a small accuracy probe, not validation of hiring accuracy.")
            return 0 if not issues else 1
    finally:
        engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true",
                        help="Use the existing Gemini API key with fictional data; may incur charges.")
    args = parser.parse_args()
    print("Local fictional calibration. Real Gemini processing:", "ON" if args.live else "OFF")
    with TemporaryDirectory(prefix="mhastry-calibration-") as temp:
        raise SystemExit(run(args.live, Path(temp)))
