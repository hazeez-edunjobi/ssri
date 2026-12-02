"""Production CORS behaviour for the dashboard origin.

Preflight and handled errors already carried CORS headers; the defect was
unhandled 500s, which Starlette's ServerErrorMiddleware renders outside
CORSMiddleware — browsers reported those as CORS failures. These tests pin
headers on preflight, success, handled-error, and unhandled-error responses.
"""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

ORIGIN = "https://ssri-gamma.vercel.app"


def _client(tmp_path: Path, monkeypatch, *, raise_server_exceptions: bool = True):
    monkeypatch.setenv("SSRI_API_ENVIRONMENT", "development")
    monkeypatch.setenv("SSRI_AUTH_ENABLED", "false")
    monkeypatch.setenv("SSRI_AUTH_DEVELOPMENT_MODE", "true")
    monkeypatch.setenv("SSRI_API_OUTPUT_ROOT", str(tmp_path))
    monkeypatch.setenv("SSRI_EXECUTION_MODE", "local")
    monkeypatch.setenv("SSRI_DEMO_MODE", "false")
    monkeypatch.setenv("SSRI_CORS_ORIGINS", ORIGIN)

    from ssri_model.api.app import create_app

    app = create_app()

    @app.get("/api/v1/cors-boom-test")
    def _boom() -> None:
        raise RuntimeError("synthetic unhandled failure")

    return TestClient(app, raise_server_exceptions=raise_server_exceptions)


def test_cors_preflight_allows_exact_dashboard_origin(
    tmp_path: Path, monkeypatch
) -> None:
    client = _client(tmp_path, monkeypatch)
    response = client.options(
        "/api/v1/assess",
        headers={
            "Origin": ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == ORIGIN
    assert "POST" in response.headers["access-control-allow-methods"]
    allow_headers = response.headers["access-control-allow-headers"].lower()
    assert "authorization" in allow_headers
    assert "content-type" in allow_headers


def test_cors_header_on_success_response(tmp_path: Path, monkeypatch) -> None:
    client = _client(tmp_path, monkeypatch)
    response = client.get("/api/v1/assess/history", headers={"Origin": ORIGIN})
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == ORIGIN


def test_cors_header_on_handled_error_response(tmp_path: Path, monkeypatch) -> None:
    client = _client(tmp_path, monkeypatch)
    response = client.post(
        "/api/v1/assess",
        json={"point": {"latitude": "not-a-number", "longitude": 3.25}},
        headers={"Origin": ORIGIN},
    )
    assert response.status_code == 422
    assert response.headers["access-control-allow-origin"] == ORIGIN


def test_cors_header_on_unhandled_500_response(tmp_path: Path, monkeypatch) -> None:
    client = _client(tmp_path, monkeypatch, raise_server_exceptions=False)
    response = client.get("/api/v1/cors-boom-test", headers={"Origin": ORIGIN})
    assert response.status_code == 500
    assert response.headers["access-control-allow-origin"] == ORIGIN
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"


def test_cors_header_absent_for_unlisted_origin(tmp_path: Path, monkeypatch) -> None:
    client = _client(tmp_path, monkeypatch)
    response = client.get(
        "/api/v1/assess/history", headers={"Origin": "https://evil.example.com"}
    )
    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") is None
