import fitz
from fastapi.testclient import TestClient

from app.main import app


def make_pdf(text: str) -> bytes:
    with fitz.open() as doc:
        page = doc.new_page()
        if text:
            page.insert_text((50, 50), text, fontsize=11)
        return doc.tobytes()


def test_resume_upload_validation():
    with TestClient(app) as client:
        login = client.post(
            "/api/v1/auth/login",
            json={
                "email": "student@mastry.in",
                "password": "Demo@12345",
            },
        )
        assert login.status_code == 200

        headers = {
            "Authorization": (
                f"Bearer {login.json()['access_token']}"
            )
        }

        before = client.get(
            "/api/v1/resumes", headers=headers
        ).json()

        # Test 1: Random PDF must be rejected.
        random_pdf = make_pdf(
            "Invoice for construction materials.\n"
            "Payment is due within thirty days."
        )

        response = client.post(
            "/api/v1/resumes/upload",
            headers=headers,
            files={
                "file": (
                    "invoice.pdf",
                    random_pdf,
                    "application/pdf",
                )
            },
        )
        assert response.status_code == 422

        # Test 2: PDF without readable text must be rejected.
        response = client.post(
            "/api/v1/resumes/upload",
            headers=headers,
            files={
                "file": (
                    "blank.pdf",
                    make_pdf(""),
                    "application/pdf",
                )
            },
        )
        assert response.status_code == 422

        after = client.get(
            "/api/v1/resumes", headers=headers
        ).json()

        assert len(before) == len(after)

        # Test 3: Valid resume must be accepted.
        valid_pdf = make_pdf(
            "Test Candidate\n"
            "SUMMARY\n"
            "Backend developer building REST APIs.\n"
            "SKILLS\n"
            "Python, FastAPI, PostgreSQL, Docker\n"
            "PROJECTS\n"
            "Developed a recruitment management system.\n"
            "EDUCATION\n"
            "B.Tech Computer Science"
        )

        response = client.post(
            "/api/v1/resumes/upload",
            headers=headers,
            files={
                "file": (
                    "resume.pdf",
                    valid_pdf,
                    "application/pdf",
                )
            },
        )

        assert response.status_code == 201, response.text
        assert response.json()["parsed_status"] == "parsed"