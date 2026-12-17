from fastapi.testclient import TestClient


def login_as(client: TestClient, identifier: str, password: str = "Cricket@2026") -> dict:
    resp = client.post("/api/auth/login", json={"identifier": identifier, "password": password})
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}
