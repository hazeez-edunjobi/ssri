"""Assess history durability: list/detail read the same durable record.

History list previously scanned only the local filesystem, so after a host
restart (ephemeral disk) it reported empty while detail could still recover
the mirrored payload from object storage. These tests pin the shared
repository behaviour with SYNTHETIC payloads only.
"""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

REMOTE_ID = "assess-remote00000001"


def _payload(assessment_id: str) -> dict:
    return {
        "assessment_id": assessment_id,
        "model_version": "ssri-model",
        "checkpoint_id": "ssri-model-test",
        "checkpoint_sha256": "0" * 64,
        "hazard_profiles": [
            {
                "hazard_type": "subsidence",
                "point_estimate": 0.588,
                "confidence_tier": "Low",
            },
            {
                "hazard_type": "landslide",
                "point_estimate": 0.524,
                "confidence_tier": "Low",
            },
            {
                "hazard_type": "sinkhole",
                "point_estimate": 0.487,
                "confidence_tier": "Low",
            },
        ],
        "location_provenance": {
            "aoi_source": "point",
            "submitted": {"latitude": 7.096460, "longitude": 3.249666, "crs": "EPSG:4326"},
        },
        "notes": ["status remains NOT_VALIDATED"],
        "spatial_output_url": None,
        "domain_similarity_calibrated": False,
    }


def _dev_client(tmp_path: Path, monkeypatch) -> TestClient:
    monkeypatch.setenv("SSRI_API_ENVIRONMENT", "development")
    monkeypatch.setenv("SSRI_AUTH_ENABLED", "false")
    monkeypatch.setenv("SSRI_AUTH_DEVELOPMENT_MODE", "true")
    monkeypatch.setenv("SSRI_API_OUTPUT_ROOT", str(tmp_path))
    monkeypatch.setenv("SSRI_EXECUTION_MODE", "local")
    monkeypatch.setenv("SSRI_DEMO_MODE", "false")

    from ssri_model.api.app import create_app

    return TestClient(create_app())


def test_history_list_recovers_remote_payloads_after_restart(
    tmp_path: Path, monkeypatch
) -> None:
    """Local disk empty (post-restart); mirrored payload must list + open."""
    import ssri_model.storage.durable as durable

    monkeypatch.setattr(
        durable, "discover_remote_assessment_ids", lambda: [REMOTE_ID]
    )

    def _fake_materialize(key: str, destination: Path) -> Path:
        assert key == f"assessments/{REMOTE_ID}/assess_response.json"
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(json.dumps(_payload(REMOTE_ID)), encoding="utf-8")
        return destination

    monkeypatch.setattr(durable, "materialize_object_to_path", _fake_materialize)

    client = _dev_client(tmp_path, monkeypatch)
    assert not (tmp_path / "assessments").exists()

    listed = client.get("/api/v1/assess/history?limit=10&offset=0")
    assert listed.status_code == 200
    body = listed.json()
    assert body["total"] >= 1
    item = next(a for a in body["assessments"] if a["assessment_id"] == REMOTE_ID)
    assert item["latitude"] == 7.096460
    assert item["longitude"] == 3.249666
    scores = {h["hazard_type"]: h["point_estimate"] for h in item["hazards"]}
    assert scores == {"subsidence": 0.588, "landslide": 0.524, "sinkhole": 0.487}

    # Detail serves the same original stored result — no inference rerun.
    detail = client.get(f"/api/v1/assess/history/{REMOTE_ID}")
    assert detail.status_code == 200
    detail_body = detail.json()
    assert detail_body["summary"]["assessment_id"] == REMOTE_ID
    assert detail_body["assessment"]["hazard_profiles"][0]["point_estimate"] == 0.588
    assert detail_body["assessment"]["checkpoint_sha256"] == "0" * 64


def test_failed_assessment_is_not_recorded(tmp_path: Path, monkeypatch) -> None:
    client = _dev_client(tmp_path, monkeypatch)

    failed = client.post("/api/v1/assess", json={})
    assert failed.status_code in {400, 422}
    assert failed.status_code != 200

    listed = client.get("/api/v1/assess/history?limit=10&offset=0")
    assert listed.status_code == 200
    assert listed.json()["total"] == 0
    assessments_dir = tmp_path / "assessments"
    if assessments_dir.exists():
        assert [p for p in assessments_dir.iterdir() if p.name.startswith("assess-")] == []


def test_empty_history_is_a_successful_empty_response(
    tmp_path: Path, monkeypatch
) -> None:
    client = _dev_client(tmp_path, monkeypatch)
    listed = client.get("/api/v1/assess/history?limit=10&offset=0")
    assert listed.status_code == 200
    body = listed.json()
    assert body["total"] == 0
    assert body["assessments"] == []


def _write_owned_assessment(root: Path, assessment_id: str, owner_key_id: str) -> None:
    assess_dir = root / "assessments" / assessment_id
    assess_dir.mkdir(parents=True, exist_ok=True)
    payload = _payload(assessment_id)
    payload["notes"] = ["status remains NOT_VALIDATED", f"requested_by={owner_key_id}"]
    (assess_dir / "assess_response.json").write_text(
        json.dumps(payload), encoding="utf-8"
    )


def test_history_isolates_records_by_owner(tmp_path: Path) -> None:
    """Another client's record is hidden (list) and not-found (detail)."""
    from tests.auth_helpers import (
        auth_header,
        build_authenticated_api_config,
        create_authenticated_client,
    )

    config, keys = build_authenticated_api_config(tmp_path, enabled=True)
    client = create_authenticated_client(tmp_path, api_config=config)
    output_root = Path(config.service_config.output_root)

    operator_entry = keys["operator"]
    user_entry = keys["user"]
    admin_entry = keys["admin"]
    assert isinstance(operator_entry, tuple)
    assert isinstance(user_entry, tuple)
    assert isinstance(admin_entry, tuple)
    operator_key, operator_record = operator_entry
    user_key, user_record = user_entry
    admin_key, _admin_record = admin_entry
    _write_owned_assessment(
        output_root, "assess-owneroperator01", operator_record.key_id
    )
    _write_owned_assessment(output_root, "assess-owneruser00001", user_record.key_id)

    operator_list = client.get(
        "/api/v1/assess/history", headers=auth_header(operator_key)
    )
    assert operator_list.status_code == 200
    operator_ids = {
        item["assessment_id"] for item in operator_list.json()["assessments"]
    }
    assert "assess-owneroperator01" in operator_ids
    assert "assess-owneruser00001" not in operator_ids
    assert operator_list.json()["total"] == len(operator_ids)

    own_detail = client.get(
        "/api/v1/assess/history/assess-owneroperator01",
        headers=auth_header(operator_key),
    )
    assert own_detail.status_code == 200
    other_detail = client.get(
        "/api/v1/assess/history/assess-owneruser00001",
        headers=auth_header(operator_key),
    )
    assert other_detail.status_code in {400, 404}
    assert "was not found" in other_detail.text

    user_list = client.get(
        "/api/v1/assess/history", headers=auth_header(user_key)
    )
    assert user_list.status_code == 200
    user_ids = {item["assessment_id"] for item in user_list.json()["assessments"]}
    assert user_ids == {"assess-owneruser00001"}

    admin_list = client.get(
        "/api/v1/assess/history", headers=auth_header(admin_key)
    )
    assert admin_list.status_code == 200
    admin_ids = {item["assessment_id"] for item in admin_list.json()["assessments"]}
    assert {"assess-owneroperator01", "assess-owneruser00001"} <= admin_ids


def test_successful_assessment_is_persisted_and_listed(
    tmp_path: Path, monkeypatch
) -> None:
    """A completed (non-demo) assessment appears in history; no rerun needed."""
    import numpy as np

    from ssri_model.architecture import SSRIModelConfig
    from ssri_model.ml.constants import CHANNEL_COUNT
    from tests.api_helpers import build_api_config
    from tests.inference_helpers import save_inference_checkpoint

    monkeypatch.setenv("SSRI_API_ENVIRONMENT", "development")
    monkeypatch.delenv("SSRI_DOMAIN_CENTROID_PATH", raising=False)
    monkeypatch.delenv("SSRI_ALLOW_FIXTURE_CHECKPOINTS", raising=False)

    ckpt = save_inference_checkpoint(
        tmp_path / "service-outputs" / "model.pt",
        model_config=SSRIModelConfig(base_channels=8, num_encoder_stages=2, dropout=0.1),
        dataset_identity={"name": "research-v0", "version": "0.1.0"},
    )
    features = tmp_path / "features.npy"
    np.save(features, np.random.randn(CHANNEL_COUNT, 8, 8).astype(np.float32))

    from ssri_model.api.app import create_app

    client = TestClient(create_app(build_api_config(tmp_path)))
    response = client.post(
        "/api/v1/assess",
        json={
            "checkpoint": str(ckpt),
            "features": str(features),
            "mc_samples": 4,
            "hazards": ["subsidence", "landslide", "sinkhole"],
        },
    )
    assert response.status_code == 200, response.text
    assessment_id = response.json()["assessment_id"]

    listed = client.get("/api/v1/assess/history?limit=10&offset=0")
    assert listed.status_code == 200
    ids = {item["assessment_id"] for item in listed.json()["assessments"]}
    assert assessment_id in ids

    detail = client.get(f"/api/v1/assess/history/{assessment_id}")
    assert detail.status_code == 200
    assert detail.json()["summary"]["assessment_id"] == assessment_id
    assert detail.json()["assessment"]["checkpoint_sha256"] == response.json()[
        "checkpoint_sha256"
    ]


def test_history_requires_auth_when_auth_enabled(tmp_path: Path) -> None:
    """Access boundary: anonymous callers get 401, never an empty list."""
    from tests.auth_helpers import (
        auth_header,
        build_authenticated_api_config,
        create_authenticated_client,
    )

    config, keys = build_authenticated_api_config(tmp_path, enabled=True)
    client = create_authenticated_client(tmp_path, api_config=config)

    anon_list = client.get("/api/v1/assess/history")
    assert anon_list.status_code == 401
    anon_detail = client.get(f"/api/v1/assess/history/{REMOTE_ID}")
    assert anon_detail.status_code == 401

    operator_key, _ = keys["operator"]
    ok = client.get("/api/v1/assess/history", headers=auth_header(operator_key))
    assert ok.status_code == 200
