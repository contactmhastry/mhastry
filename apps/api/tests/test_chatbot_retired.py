from fastapi.testclient import TestClient

from app.main import app


def test_chatbot_endpoints_are_retired():
    client = TestClient(app)

    endpoints = [
        "/api/v1/ai/chat",
        "/api/v1/ai/chat/stream",
        "/api/v1/ai/chat/cancel",
        "/api/v1/ai/execute",
    ]

    for endpoint in endpoints:
        response = client.post(endpoint)

        assert response.status_code == 410
        assert response.json()["detail"] == (
            "AI chatbot has been discontinued."
        )