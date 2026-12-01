"""Synthetic tests for spectral / Euler / SPI depth estimators and IDW surfaces."""

from __future__ import annotations

import math

import numpy as np
import pytest

from ssri_model.geological.independent_depth_surface import (
    build_independent_depth_surface,
    idw_interpolate,
)
from ssri_model.geological.magnetic_depth_estimation import (
    assess_grid_suitability,
    compare_depth_methods,
    euler_deconvolution_3d,
    source_parameter_imaging,
    spector_grant_depth_from_raps,
)
from ssri_model.geological.magnetic_processing import (
    OPERATION_THD,
    canonicalize_magnetic_operation,
    first_horizontal_derivative,
    radially_averaged_power_spectrum,
    run_magnetic_operation,
)


def _dipole_like_grid(
    ny: int = 64,
    nx: int = 64,
    *,
    dx: float = 50.0,
    depth_m: float = 400.0,
) -> tuple[np.ndarray, np.ndarray, float, float, float, float]:
    """Smooth positive anomaly whose spectral content is depth-sensitive."""
    yy, xx = np.mgrid[0:ny, 0:nx]
    cx, cy = (nx - 1) / 2.0, (ny - 1) / 2.0
    # Approximate vertical dipole falloff with depth scale
    r2 = ((xx - cx) * dx) ** 2 + ((yy - cy) * dx) ** 2 + depth_m**2
    grid = (depth_m**3 / np.power(r2, 1.5)).astype(np.float32)
    mask = np.ones_like(grid, dtype=bool)
    xmin = 0.0
    ymax = ny * dx
    return grid, mask, dx, dx, xmin, ymax


def test_thd_alias_matches_fhd() -> None:
    assert canonicalize_magnetic_operation("thd") == OPERATION_THD
    grid, mask, dx, dy, _, _ = _dipole_like_grid()
    a, _ = first_horizontal_derivative(grid, mask, dx=dx, dy=dy)
    b, meta = run_magnetic_operation(
        OPERATION_THD, grid, mask, dx=dx, dy=dy, params={}, nodata=-9999.0
    )
    assert np.allclose(a[mask], b[mask], rtol=1e-5)
    assert meta["operation"] == OPERATION_THD


def test_spector_grant_recovers_positive_depth_on_synthetic() -> None:
    grid, mask, dx, dy, _, _ = _dipole_like_grid(depth_m=500.0)
    raps, _ = radially_averaged_power_spectrum(grid, mask, dx=dx, dy=dy, n_bins=48)
    # Mid-wavenumber band away from DC and Nyquist
    k = np.asarray(raps["wavenumber_rad_per_m"], dtype=float)
    k_pos = k[np.isfinite(k) & (k > 0)]
    k_lo = float(np.percentile(k_pos, 15))
    k_hi = float(np.percentile(k_pos, 55))
    result = spector_grant_depth_from_raps(
        raps,
        bands=[{"name": "mid", "k_min": k_lo, "k_max": k_hi}],
        min_points_per_band=4,
    )
    assert result["ok"] is True
    depth = result["bands"][0]["depth_to_magnetic_source_m"]
    assert depth is not None and depth > 0
    # Order-of-magnitude sanity (not exact dipole inversion)
    assert 50.0 < depth < 5000.0
    assert result["method"]["terminology"] == "depth_to_magnetic_sources"
    assert result["method"]["not_automatically_basement"] is True


def test_euler_accepts_solutions_on_synthetic() -> None:
    grid, mask, dx, dy, xmin, ymax = _dipole_like_grid(ny=48, nx=48, depth_m=300.0)
    suitability = assess_grid_suitability(grid, mask, dx=dx, dy=dy)
    assert suitability["suitable"] is True
    result = euler_deconvolution_3d(
        grid,
        mask,
        dx=dx,
        dy=dy,
        xmin=xmin,
        ymax=ymax,
        structural_index=1.0,
        window=7,
        step=4,
        min_accept=5,
    )
    assert result["n_accepted"] >= 5
    assert result["statistics"]["depth_m_median"] is not None
    assert result["statistics"]["depth_m_median"] > 0


def test_spi_produces_finite_depths() -> None:
    grid, mask, dx, dy, xmin, ymax = _dipole_like_grid(ny=48, nx=48, depth_m=250.0)
    result = source_parameter_imaging(
        grid, mask, dx=dx, dy=dy, xmin=xmin, ymax=ymax, max_depth_m=5000.0
    )
    assert result["ok"] is True
    assert result["n_accepted"] > 0
    assert result["statistics"]["depth_m_mean"] is not None
    depth_grid = result["depth_grid"]
    assert np.any(np.isfinite(depth_grid) & (depth_grid > 0))


def test_compare_methods_does_not_average() -> None:
    rows = compare_depth_methods(
        [
            {
                "operation": "spectral_depth",
                "ok": True,
                "statistics": {"depth_m_mean": 400.0, "n_bands_accepted": 1},
            },
            {
                "operation": "euler_deconvolution",
                "ok": True,
                "n_accepted": 10,
                "n_rejected": 2,
                "statistics": {"depth_m_mean": 350.0},
            },
        ]
    )
    assert rows["comparison_mode"] == "side_by_side_not_combined"
    assert len(rows["rows"]) == 2


def test_idw_recovers_plane() -> None:
    # z = 10 + 0.01*x + 0.02*y on a sparse sample
    rng = np.random.default_rng(0)
    x = rng.uniform(0, 1000, size=40)
    y = rng.uniform(0, 1000, size=40)
    z = 10 + 0.01 * x + 0.02 * y
    grid, mask, meta = idw_interpolate(
        x, y, z, xmin=0, xmax=1000, ymin=0, ymax=1000, dx=50, dy=50, power=2.0
    )
    assert meta["method"] == "inverse_distance_weighting"
    vals = grid[mask]
    assert vals.size > 0
    # Mean should be near true plane mean over domain
    assert 10 < float(vals.mean()) < 50


def test_independent_surface_rejects_tmi_measurement() -> None:
    csv = b"x,y,z\n0,0,10\n100,0,12\n0,100,11\n100,100,13\n"
    with pytest.raises(ValueError, match="overburden_thickness|depth_to_bedrock"):
        build_independent_depth_surface(
            csv,
            measurement_type="total_magnetic_intensity",
            crs="EPSG:32631",
            units="m",
        )


def test_independent_surface_builds_for_overburden() -> None:
    csv = b"x,y,z\n0,0,10\n100,0,12\n0,100,11\n100,100,13\n50,50,11.5\n"
    result = build_independent_depth_surface(
        csv,
        measurement_type="overburden_thickness",
        crs="EPSG:32631",
        units="m",
        resolution_m=25.0,
    )
    assert result["ok"] is True
    assert result["not_from_tmi"] is True
    assert result["observations"]["n"] == 5
    assert result["grid"].shape[0] >= 2
