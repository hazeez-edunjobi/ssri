"""Build WGS84 corner metadata for georeferenced magnetic GeoTIFF overlays.

The PNG itself is not a GeoTIFF; corners come from the GeoTIFF georeference.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np

from ssri_model.geological.abeokuta_crs import transform_xy
from ssri_model.geological.magnetic_processing import grid_stats, write_map_raster_png


def geotiff_path_for_operation(derived_dir: Path, operation: str) -> Path | None:
    if operation == "tmi":
        path = derived_dir / "tmi_grid.tif"
    elif operation == "candidate_lineament_extraction":
        path = derived_dir / "lineaments" / "lineament_density.tif"
    else:
        path = derived_dir / f"{operation}.tif"
    return path if path.is_file() else None


def map_png_name_for_operation(operation: str) -> str:
    if operation == "tmi":
        return "tmi_map.png"
    if operation == "candidate_lineament_extraction":
        return "lineament_density_map.png"
    return f"{operation}_map.png"


def ensure_map_png_from_geotiff(geotiff_path: Path, map_png_path: Path) -> dict[str, Any]:
    import rasterio

    with rasterio.open(geotiff_path) as ds:
        band = ds.read(1).astype(np.float64)
        nodata = ds.nodata
        if nodata is None:
            nodata = -9999.0
        mask = np.isfinite(band) & (band != float(nodata))
        # Approximate near-nodata tolerance used elsewhere.
        mask &= np.abs(band - float(nodata)) > 1e-6
        stats = write_map_raster_png(map_png_path, band, mask)
        return {
            "statistics": stats,
            "width": int(ds.width),
            "height": int(ds.height),
            "crs": str(ds.crs) if ds.crs else None,
            "bounds": {
                "left": float(ds.bounds.left),
                "bottom": float(ds.bounds.bottom),
                "right": float(ds.bounds.right),
                "top": float(ds.bounds.top),
            },
        }


def corners_wgs84_from_geotiff(geotiff_path: Path) -> dict[str, Any]:
    """Return MapLibre ImageSource corners [TL, TR, BR, BL] in WGS84 when possible."""
    import rasterio
    from rasterio.warp import transform_bounds

    with rasterio.open(geotiff_path) as ds:
        if ds.crs is None:
            return {
                "ok": False,
                "error": "GeoTIFF has no CRS; cannot place on WGS84 basemap.",
                "corners_wgs84": None,
            }
        left, bottom, right, top = ds.bounds
        try:
            w, s, e, n = transform_bounds(ds.crs, "EPSG:4326", left, bottom, right, top, densify_pts=21)
        except Exception as exc:  # noqa: BLE001 — surface transform failures honestly
            # Fallback via abeokuta helper for EPSG-coded CRS strings.
            try:
                xs = np.array([left, right, right, left], dtype=np.float64)
                ys = np.array([top, top, bottom, bottom], dtype=np.float64)
                lon, lat = transform_xy(xs, ys, source_crs=str(ds.crs), target_crs="EPSG:4326")
                corners = [
                    [float(lon[0]), float(lat[0])],
                    [float(lon[1]), float(lat[1])],
                    [float(lon[2]), float(lat[2])],
                    [float(lon[3]), float(lat[3])],
                ]
                return {
                    "ok": True,
                    "corners_wgs84": corners,
                    "bounds_wgs84": [
                        float(min(lon)),
                        float(min(lat)),
                        float(max(lon)),
                        float(max(lat)),
                    ],
                    "source_crs": str(ds.crs),
                    "note": f"Corner transform via pyproj helper after rasterio failure: {exc}",
                }
            except Exception as exc2:  # noqa: BLE001
                return {
                    "ok": False,
                    "error": f"Could not transform GeoTIFF bounds to WGS84: {exc2}",
                    "corners_wgs84": None,
                    "source_crs": str(ds.crs),
                }
        corners = [
            [float(w), float(n)],  # top-left
            [float(e), float(n)],  # top-right
            [float(e), float(s)],  # bottom-right
            [float(w), float(s)],  # bottom-left
        ]
        return {
            "ok": True,
            "corners_wgs84": corners,
            "bounds_wgs84": [float(w), float(s), float(e), float(n)],
            "source_crs": str(ds.crs),
            "processing_bounds": {
                "left": float(left),
                "bottom": float(bottom),
                "right": float(right),
                "top": float(top),
            },
        }


def build_map_overlay(
    derived_dir: Path,
    operation: str,
    *,
    units: str | None = None,
) -> dict[str, Any]:
    geotiff = geotiff_path_for_operation(derived_dir, operation)
    if geotiff is None:
        return {
            "ok": False,
            "operation": operation,
            "error": "GeoTIFF not found for this operation.",
            "geotiff_exists": False,
        }
    map_name = map_png_name_for_operation(operation)
    if operation == "candidate_lineament_extraction":
        map_png = derived_dir / "lineaments" / map_name
    else:
        map_png = derived_dir / map_name
    rendered = ensure_map_png_from_geotiff(geotiff, map_png)
    corners = corners_wgs84_from_geotiff(geotiff)
    stats = rendered.get("statistics") or grid_stats(
        np.zeros((1, 1)), np.zeros((1, 1), dtype=bool)
    )
    return {
        "ok": bool(corners.get("ok")),
        "operation": operation,
        "geotiff_exists": True,
        "map_png": map_name,
        "map_png_relpath": (
            f"working/derived/lineaments/{map_name}"
            if operation == "candidate_lineament_extraction"
            else f"working/derived/{map_name}"
        ),
        "units": units,
        "statistics": stats,
        "width": rendered.get("width"),
        "height": rendered.get("height"),
        "source_crs": corners.get("source_crs") or rendered.get("crs"),
        "corners_wgs84": corners.get("corners_wgs84"),
        "bounds_wgs84": corners.get("bounds_wgs84"),
        "processing_bounds": corners.get("processing_bounds") or rendered.get("bounds"),
        "error": None if corners.get("ok") else corners.get("error"),
        "note": (
            "Map PNG is a rendered image. Place it with corners_wgs84 on a WGS84 basemap. "
            "Prefer the GeoTIFF for georeferenced analysis."
        ),
    }
