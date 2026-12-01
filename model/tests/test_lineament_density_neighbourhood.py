"""Lineament density neighbourhood honesty (no catalogue / DB required).

Imports the overlay module by file path so ``ssri_model.api`` package init
(which may construct distributed Postgres infra from ambient .env) is avoided.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path


def _load_sample_fn():
    path = (
        Path(__file__).resolve().parents[1]
        / "src"
        / "ssri_model"
        / "api"
        / "geological_conditioning_overlay.py"
    )
    spec = importlib.util.spec_from_file_location(
        "ssri_geo_conditioning_overlay_isolated", path
    )
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod._sample_lineaments_at_point


_sample_lineaments_at_point = _load_sample_fn()


def test_zero_density_explains_empty_neighbourhood_not_missing_data() -> None:
    # Segments exist but all lie far outside the 500 m window around the AOI.
    segments = [(10000.0, 10000.0, 10100.0, 10100.0)]
    sampled = _sample_lineaments_at_point(segments=segments, x=0.0, y=0.0, window_m=500.0)
    dens = sampled["density"]
    dist = sampled["distance"]
    assert dens["status"] == "available"
    assert dens["value"] == 0.0
    assert dens["neighbourhood_window_m"] == 500.0
    assert "500" in (dens.get("reason") or "")
    assert "not a substitute for missing data" in (dens.get("reason") or "").lower()
    assert dist["status"] == "available"
    assert dist["value"] is not None and float(dist["value"]) > 0


def test_density_positive_when_segment_crosses_window() -> None:
    segments = [(-10.0, 0.0, 10.0, 0.0)]
    sampled = _sample_lineaments_at_point(segments=segments, x=0.0, y=0.0, window_m=500.0)
    dens = sampled["density"]
    assert dens["status"] == "available"
    assert dens["value"] is not None and float(dens["value"]) > 0
    assert dens.get("reason") is None
