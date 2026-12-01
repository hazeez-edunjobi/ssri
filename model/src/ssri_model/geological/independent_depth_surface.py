"""Interpolate independently measured depth / overburden point observations.

Never derives thickness from TMI or gravity. Depth-to-bedrock and overburden
thickness remain distinct measurement types.
"""

from __future__ import annotations

import csv
import io
import math
from typing import Any

import numpy as np

SOFTWARE_ID = "ssri_model.geological.independent_depth_surface"
SOFTWARE_VERSION = "1.0.0"


def parse_observation_csv(
    content: bytes,
    *,
    x_column: str | int | None = None,
    y_column: str | int | None = None,
    z_column: str | int | None = None,
) -> dict[str, Any]:
    """Parse X/Y/Z observation table. Raises ValueError on empty/invalid input."""
    text = content.decode("utf-8-sig", errors="replace")
    reader = csv.reader(io.StringIO(text))
    rows = [r for r in reader if any(c.strip() for c in r)]
    if len(rows) < 2:
        raise ValueError("Observation CSV needs a header and at least one data row.")
    header = [c.strip() for c in rows[0]]

    def _col(key: str | int | None, fallbacks: list[str]) -> int:
        if isinstance(key, int):
            return key
        if isinstance(key, str) and key.strip():
            low = key.strip().lower()
            for i, h in enumerate(header):
                if h.lower() == low:
                    return i
            raise ValueError(f"Column '{key}' not found in header {header}")
        for name in fallbacks:
            for i, h in enumerate(header):
                if h.lower() == name:
                    return i
        raise ValueError(f"Could not detect columns for {fallbacks} in {header}")

    xi = _col(x_column, ["x", "easting", "lon", "longitude", "east"])
    yi = _col(y_column, ["y", "northing", "lat", "latitude", "north"])
    zi = _col(z_column, ["z", "depth", "thickness", "value", "overburden", "depth_m"])

    xs: list[float] = []
    ys: list[float] = []
    zs: list[float] = []
    for row in rows[1:]:
        if max(xi, yi, zi) >= len(row):
            continue
        try:
            x = float(row[xi])
            y = float(row[yi])
            z = float(row[zi])
        except ValueError:
            continue
        if not (math.isfinite(x) and math.isfinite(y) and math.isfinite(z)):
            continue
        xs.append(x)
        ys.append(y)
        zs.append(z)
    if len(xs) < 3:
        raise ValueError("Need at least 3 finite observation points for interpolation.")
    return {
        "x": np.asarray(xs, dtype=np.float64),
        "y": np.asarray(ys, dtype=np.float64),
        "z": np.asarray(zs, dtype=np.float64),
        "n": len(xs),
        "header": header,
        "columns": {"x": xi, "y": yi, "z": zi},
    }


def idw_interpolate(
    x: np.ndarray,
    y: np.ndarray,
    z: np.ndarray,
    *,
    xmin: float,
    xmax: float,
    ymin: float,
    ymax: float,
    dx: float,
    dy: float,
    power: float = 2.0,
    nodata: float = -9999.0,
) -> tuple[np.ndarray, np.ndarray, dict[str, Any]]:
    """Inverse-distance weighting to a regular north-up grid."""
    if dx <= 0 or dy <= 0:
        raise ValueError("dx and dy must be positive")
    nx = max(2, int(math.ceil((xmax - xmin) / dx)))
    ny = max(2, int(math.ceil((ymax - ymin) / dy)))
    xs = xmin + (np.arange(nx) + 0.5) * dx
    ys = ymax - (np.arange(ny) + 0.5) * dy  # north-up
    XX, YY = np.meshgrid(xs, ys)
    grid = np.full((ny, nx), nodata, dtype=np.float32)
    # Vectorised IDW in chunks to limit memory
    pts = np.column_stack([x, y])
    for r in range(ny):
        qx = XX[r]
        qy = YY[r]
        # distances to all observations
        dxp = qx[:, None] - pts[None, :, 0]
        dyp = qy[:, None] - pts[None, :, 1]
        dist = np.sqrt(dxp * dxp + dyp * dyp)
        exact = dist < 1e-9
        w = np.where(exact, 0.0, 1.0 / np.power(np.maximum(dist, 1e-9), power))
        # If any exact match in a cell, take that observation value
        has_exact = np.any(exact, axis=1)
        num = (w * z[None, :]).sum(axis=1)
        den = w.sum(axis=1)
        vals = np.divide(num, den, out=np.full(nx, nodata, dtype=np.float64), where=den > 0)
        if np.any(has_exact):
            # first exact observation index
            idx = np.argmax(exact, axis=1)
            vals = np.where(has_exact, z[idx], vals)
        grid[r, :] = vals.astype(np.float32)

    density = float(len(x) / max((xmax - xmin) * (ymax - ymin), 1.0))
    meta = {
        "method": "inverse_distance_weighting",
        "power": power,
        "formula": "z_hat = Σ (z_i / d_i^p) / Σ (1 / d_i^p)",
        "nx": nx,
        "ny": ny,
        "xmin": xmin,
        "ymax": ymax,
        "dx_m": dx,
        "dy_m": dy,
        "n_observations": int(len(x)),
        "observation_density_per_m2": density,
        "nodata": nodata,
        "software": SOFTWARE_ID,
        "software_version": SOFTWARE_VERSION,
        "scientific_validation_status": "NOT_VALIDATED",
        "limitations": [
            "IDW is a local smoother; it does not model geology.",
            "Extrapolation beyond observation convex hull is unreliable.",
            "Sparse observations produce artefacts that must be disclosed.",
        ],
    }
    mask = np.isfinite(grid) & (grid != nodata)
    return grid, mask, meta


def build_independent_depth_surface(
    content: bytes,
    *,
    measurement_type: str,
    crs: str,
    units: str | None,
    resolution_m: float = 100.0,
    power: float = 2.0,
    x_column: str | int | None = None,
    y_column: str | int | None = None,
    z_column: str | int | None = None,
    nodata: float = -9999.0,
) -> dict[str, Any]:
    """Full pipeline: parse → IDW → statistics. Caller writes GeoTIFF/CSV."""
    mt = (measurement_type or "").strip().lower()
    if mt not in {
        "overburden_thickness",
        "depth_to_bedrock",
        "depth_to_basement",
        "depth_to_interface",
    }:
        raise ValueError(
            "Independent depth surface requires measurement_type "
            "overburden_thickness or depth_to_bedrock (not TMI)."
        )
    obs = parse_observation_csv(
        content, x_column=x_column, y_column=y_column, z_column=z_column
    )
    x, y, z = obs["x"], obs["y"], obs["z"]
    pad = float(resolution_m)
    xmin, xmax = float(x.min()) - pad, float(x.max()) + pad
    ymin, ymax = float(y.min()) - pad, float(y.max()) + pad
    grid, mask, meta = idw_interpolate(
        x,
        y,
        z,
        xmin=xmin,
        xmax=xmax,
        ymin=ymin,
        ymax=ymax,
        dx=float(resolution_m),
        dy=float(resolution_m),
        power=power,
        nodata=nodata,
    )
    vals = grid[mask]
    return {
        "ok": True,
        "measurement_type": mt,
        "crs": crs,
        "units": units,
        "observations": {
            "n": obs["n"],
            "x": x.tolist(),
            "y": y.tolist(),
            "z": z.tolist(),
            "z_min": float(z.min()),
            "z_max": float(z.max()),
            "z_mean": float(z.mean()),
        },
        "grid": grid,
        "mask": mask,
        "interpolation": meta,
        "statistics": {
            "grid_min": float(vals.min()) if vals.size else None,
            "grid_max": float(vals.max()) if vals.size else None,
            "grid_mean": float(vals.mean()) if vals.size else None,
        },
        "terminology_note": (
            "overburden_thickness and depth_to_bedrock are not interchangeable; "
            "this surface preserves the declared measurement_type."
        ),
        "not_from_tmi": True,
        "scientific_validation_status": "NOT_VALIDATED",
        "software": SOFTWARE_ID,
        "software_version": SOFTWARE_VERSION,
    }
