"""Acceptance: arbitrary client TMI survey vs Abeokuta reference isolation.

Uses a clearly labelled synthetic UTM survey — never presented as a real field
campaign. Verifies dataset-scoped processing and that Abeokuta artifacts do not
leak into the client dataset.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest

from ssri_model.geological.magnetic_processing import (
    merge_magnetic_params,
    require_rte_geomagnetic_params,
)
from ssri_model.geological.service import GeologicalService
from ssri_model.geological.storage import GeologicalStorage

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "geological"
ABEOKUTA_ID = "geo_be00a34ad6f4"
SYNTH_CSV = FIXTURES / "tmi_synthetic_client_utm.csv"


def _build_dense_synthetic_csv(path: Path) -> None:
    """40×40 lattice at 50 m with a dipole-like anomaly (synthetic label only)."""
    rows = ["X,Y,Z"]
    xmin, ymin, dx = 510000.0, 1010000.0, 50.0
    cx, cy = xmin + 20 * dx, ymin + 20 * dx
    for j in range(40):
        for i in range(40):
            x = xmin + i * dx
            y = ymin + j * dx
            r2 = (x - cx) ** 2 + (y - cy) ** 2 + 250.0**2
            z = 80.0 + 40000.0 / (r2**0.75)
            rows.append(f"{x:.1f},{y:.1f},{z:.4f}")
    path.write_text("\n".join(rows) + "\n", encoding="utf-8")


def test_merge_magnetic_params_does_not_inherit_abeokuta_by_default() -> None:
    params = merge_magnetic_params({})
    assert "inclination_deg" not in params or params.get("inclination_deg") is None
    with pytest.raises(ValueError, match="inclination_deg"):
        require_rte_geomagnetic_params(params)
    abe = merge_magnetic_params({}, use_abeokuta_defaults=True)
    assert abe["inclination_deg"] == pytest.approx(11.04)
    declared = merge_magnetic_params({"inclination_deg": -5.0, "declination_deg": 12.0})
    assert declared["inclination_deg"] == -5.0
    assert declared["declination_deg"] == 12.0


def test_client_workflow_isolated_from_abeokuta(tmp_path: Path) -> None:
    # Local catalogue under tmp — also try to read Abeokuta from repo outputs if present
    repo_outputs = Path(__file__).resolve().parents[2].parent / "data" / "outputs"
    storage = GeologicalStorage(tmp_path)
    svc = GeologicalService(storage)

    dense = tmp_path / "synthetic_client_tmi.csv"
    _build_dense_synthetic_csv(dense)
    content = dense.read_bytes()

    record = svc.create(
        display_name="SYNTHETIC client UTM TMI (not a real survey)",
        asset_kind="point_grid_csv",
        description="Acceptance fixture — synthetic only",
        source_client="acceptance_test",
        notes="SYNTHETIC_TEST_FIXTURE",
    )
    geo_id = record.geo_id
    assert geo_id != ABEOKUTA_ID

    svc.upload_csv(geo_id, filename="synthetic_client_tmi.csv", content=content)
    svc.declare(
        geo_id,
        {
            "measurement_type": "total_magnetic_intensity",
            "crs": "EPSG:32631",
            "working_crs": "EPSG:32631",
            "units": "nT",
            "x_column": "X",
            "y_column": "Y",
            "z_column": "Z",
            "provenance": {
                "synthetic_fixture": True,
                "not_a_real_survey": True,
                "publication_magnetic_params": {
                    "inclination_deg": -30.0,
                    "declination_deg": 15.0,
                    "source": "acceptance_test_declared",
                },
            },
        },
    )
    svc.validate(geo_id)

    record, workflow = svc.run_research_workflow(
        geo_id,
        resolution=50.0,
        inclination_deg=-30.0,
        declination_deg=15.0,
        run_rte=True,
        run_lineaments=True,
        run_depth=True,
        structural_index=1.0,
    )
    assert record.geo_id == geo_id
    assert record.processing_status == "processed"
    assert workflow["geo_id"] == geo_id

    derived = storage.dataset_dir(geo_id) / "working" / "derived"
    assert (derived / "tmi_grid.tif").is_file()
    assert (derived / "analytic_signal.tif").is_file()
    assert (derived / "first_vertical_derivative.tif").is_file()
    assert (derived / "total_horizontal_derivative.tif").is_file()
    assert (derived / "tilt_derivative.tif").is_file()
    assert (derived / "depth" / "spectral_depth.json").is_file()
    assert (derived / "depth" / "depth_comparison.json").is_file()

    # Original immutable
    original = storage.resolve_under(geo_id, "original/synthetic_client_tmi.csv")
    assert original.read_bytes() == content

    spectral = json.loads((derived / "depth" / "spectral_depth.json").read_text(encoding="utf-8"))
    assert spectral.get("ok") is True
    client_depth = (spectral.get("statistics") or {}).get("depth_m_median")
    assert client_depth is not None

    # Isolation: no Abeokuta geo_id paths under this dataset
    for path in derived.rglob("*"):
        if path.is_file():
            text = path.read_bytes()[:200].decode("utf-8", errors="ignore")
            assert ABEOKUTA_ID not in text
            assert "abeokuta" not in path.name.lower()

    products = svc.list_magnetic_products(geo_id)
    assert products["geo_id"] == geo_id
    assert products.get("depth_to_magnetic_sources") is not None

    # Abeokuta regression: if present on disk, still readable and distinct
    abe_root = repo_outputs / "geological" / "datasets" / ABEOKUTA_ID
    if abe_root.is_dir() and (abe_root / "dataset.json").is_file():
        abe_storage = GeologicalStorage(repo_outputs)
        abe = abe_storage.get(ABEOKUTA_ID)
        assert abe.geo_id == ABEOKUTA_ID
        assert abe.content_sha256 != record.content_sha256
        abe_spec = abe_root / "working" / "derived" / "depth" / "spectral_depth.json"
        if abe_spec.is_file():
            abe_spectral = json.loads(abe_spec.read_text(encoding="utf-8"))
            abe_depth = (abe_spectral.get("statistics") or {}).get("depth_m_median")
            # Values must not be identical copies of each other when both exist
            if abe_depth is not None and client_depth is not None:
                assert float(abe_depth) != float(client_depth) or abe.content_sha256 != record.content_sha256

    # Reload persistence
    reloaded = storage.get(geo_id)
    assert reloaded.processing_status == "processed"
    assert (reloaded.processing_report or {}).get("research_workflow")
    assert (reloaded.processing_report or {}).get("depth_to_magnetic_sources")
