"""Map overlay metadata helpers (chrome-free PNG + WGS84 corners)."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest

# Optional dependency: skip the module when rasterio is unavailable.
pytest.importorskip("rasterio")

import rasterio  # noqa: E402
from rasterio.transform import from_origin  # noqa: E402

from ssri_model.geological.map_overlay import (  # noqa: E402
    build_map_overlay,
    map_png_name_for_operation,
)


def test_map_png_name_for_operation() -> None:
    assert map_png_name_for_operation("tmi") == "tmi_map.png"
    assert map_png_name_for_operation("gaussian") == "gaussian_map.png"


def test_build_map_overlay_from_geotiff(tmp_path: Path) -> None:
    derived = tmp_path / "derived"
    derived.mkdir()
    tif = derived / "tmi_grid.tif"
    data = np.array([[1.0, 2.0], [3.0, 4.0]], dtype=np.float32)
    transform = from_origin(500000.0, 800000.0, 100.0, 100.0)
    with rasterio.open(
        tif,
        "w",
        driver="GTiff",
        height=2,
        width=2,
        count=1,
        dtype="float32",
        crs="EPSG:32631",
        transform=transform,
        nodata=-9999.0,
    ) as dst:
        dst.write(data, 1)

    payload = build_map_overlay(derived, "tmi", units="nT")
    assert payload["geotiff_exists"] is True
    assert payload["map_png"] == "tmi_map.png"
    assert (derived / "tmi_map.png").is_file()
    assert payload["ok"] is True
    assert payload["corners_wgs84"] is not None
    assert len(payload["corners_wgs84"]) == 4
    assert payload["units"] == "nT"
    assert "not a GeoTIFF" in (payload.get("note") or "").lower() or "GeoTIFF" in (
        payload.get("note") or ""
    )
