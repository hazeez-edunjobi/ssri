"""Depth-to-magnetic-source estimators for gridded TMI products.

Methods (each optional, documented, never silently mixed):
  - Spector–Grant spectral depth on radially averaged power spectrum
  - Windowed 3D Euler deconvolution with explicit structural index
  - Source Parameter Imaging (SPI) from local wavenumber of the tilt derivative

Terminology: results are **depth to magnetic sources** unless independent geology
supports a basement interpretation. Status remains NOT_VALIDATED.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np

SOFTWARE_ID = "ssri_model.geological.magnetic_depth_estimation"
SOFTWARE_VERSION = "1.0.0"

OPERATION_SPECTRAL_DEPTH = "spectral_depth"
OPERATION_EULER = "euler_deconvolution"
OPERATION_SPI = "source_parameter_imaging"
OPERATION_THD = "total_horizontal_derivative"

DEPTH_OPERATIONS = (
    OPERATION_SPECTRAL_DEPTH,
    OPERATION_EULER,
    OPERATION_SPI,
)


def assess_grid_suitability(
    grid: np.ndarray,
    mask: np.ndarray,
    *,
    dx: float,
    dy: float,
    min_valid_cells: int = 64,
    max_aspect_ratio: float = 4.0,
) -> dict[str, Any]:
    """Software QC for whether depth methods may be attempted."""
    valid = mask & np.isfinite(grid)
    n_valid = int(np.count_nonzero(valid))
    reasons: list[str] = []
    if dx <= 0 or dy <= 0:
        reasons.append("Grid spacing must be positive metres.")
    if abs(dx - dy) / max(dx, dy, 1e-9) > 0.25:
        reasons.append(
            f"Anisotropic spacing dx={dx:.3g} m, dy={dy:.3g} m may bias spectral/Euler estimates."
        )
    if n_valid < min_valid_cells:
        reasons.append(
            f"Only {n_valid} valid cells; need at least {min_valid_cells} for depth analysis."
        )
    rows = np.any(valid, axis=1)
    cols = np.any(valid, axis=0)
    if rows.any() and cols.any():
        h = int(np.count_nonzero(rows))
        w = int(np.count_nonzero(cols))
        aspect = max(h, w) / max(min(h, w), 1)
        if aspect > max_aspect_ratio:
            reasons.append(
                f"Survey footprint aspect ratio {aspect:.1f} is extreme for radial spectrum methods."
            )
    ok = not reasons or all("Anisotropic" in r or "aspect" in r for r in reasons)
    # Anisotropy/aspect are warnings; insufficient cells / bad spacing block.
    blocking = [
        r
        for r in reasons
        if "positive" in r or "Only" in r or "need at least" in r
    ]
    return {
        "suitable": len(blocking) == 0,
        "blocking": blocking,
        "warnings": [r for r in reasons if r not in blocking],
        "n_valid_cells": n_valid,
        "dx_m": dx,
        "dy_m": dy,
        "ok_note": ok,
    }


def spector_grant_depth_from_raps(
    raps: dict[str, Any],
    *,
    bands: list[dict[str, float]] | None = None,
    min_points_per_band: int = 4,
) -> dict[str, Any]:
    """Spector–Grant depth estimates from an existing RAPS payload.

    For radially averaged **power** spectrum vs angular wavenumber k [rad/m]:

        ln P(k) ≈ A − 2 z k

    hence ``z = −slope / 2`` (metres) for each fitted band (Spector & Grant 1970
    adapted to angular wavenumber). Depths are **magnetic source depths**, not
    automatically crystalline basement.
    """
    k = np.asarray(raps.get("wavenumber_rad_per_m") or [], dtype=np.float64)
    power = np.asarray(
        [np.nan if v is None else float(v) for v in (raps.get("mean_power") or [])],
        dtype=np.float64,
    )
    if k.size == 0 or power.size != k.size:
        return {
            "operation": OPERATION_SPECTRAL_DEPTH,
            "ok": False,
            "error": "RAPS payload missing wavenumber/power arrays.",
            "scientific_validation_status": "NOT_VALIDATED",
        }

    if not bands:
        k_pos = k[np.isfinite(k) & (k > 0)]
        if k_pos.size < 8:
            return {
                "operation": OPERATION_SPECTRAL_DEPTH,
                "ok": False,
                "error": "Insufficient RAPS bins for default spectral bands.",
                "scientific_validation_status": "NOT_VALIDATED",
            }
        k_lo, k_hi = float(np.percentile(k_pos, 10)), float(np.percentile(k_pos, 90))
        mid = 0.5 * (k_lo + k_hi)
        bands = [
            {"name": "deep_band", "k_min": k_lo, "k_max": mid},
            {"name": "shallow_band", "k_min": mid, "k_max": k_hi},
        ]

    fits: list[dict[str, Any]] = []
    for band in bands:
        name = str(band.get("name") or "band")
        k_min = float(band["k_min"])
        k_max = float(band["k_max"])
        if k_max <= k_min:
            fits.append(
                {
                    "name": name,
                    "ok": False,
                    "error": "k_max must exceed k_min",
                    "k_min": k_min,
                    "k_max": k_max,
                }
            )
            continue
        sel = (
            np.isfinite(k)
            & np.isfinite(power)
            & (power > 0)
            & (k >= k_min)
            & (k <= k_max)
        )
        n = int(np.count_nonzero(sel))
        if n < min_points_per_band:
            fits.append(
                {
                    "name": name,
                    "ok": False,
                    "error": f"Need ≥{min_points_per_band} bins; found {n}",
                    "k_min": k_min,
                    "k_max": k_max,
                    "n_points": n,
                }
            )
            continue
        kk = k[sel]
        ln_p = np.log(power[sel])
        # Linear regression ln P = a + b k  (angular k, rad/m)
        # Spector–Grant with cycles/m f=k/(2π): ln P = C - 4π z f
        # ⇒ d(ln P)/dk = -2 z  ⇒  z = -slope/2. Conventions must not be mixed.
        b, a = np.polyfit(kk, ln_p, 1)
        depth = float(-b / 2.0)
        resid = ln_p - (a + b * kk)
        rmse = float(np.sqrt(np.mean(resid**2)))
        ss_tot = float(np.sum((ln_p - np.mean(ln_p)) ** 2))
        r2 = float(1.0 - np.sum(resid**2) / ss_tot) if ss_tot > 0 else None
        # Slope standard error
        dof = max(n - 2, 1)
        s_err = float(np.sqrt(np.sum(resid**2) / dof))
        sxx = float(np.sum((kk - np.mean(kk)) ** 2))
        slope_se = float(s_err / math.sqrt(sxx)) if sxx > 0 else None
        depth_se = float(slope_se / 2.0) if slope_se is not None else None
        fits.append(
            {
                "name": name,
                "ok": depth > 0 and math.isfinite(depth),
                "k_min": k_min,
                "k_max": k_max,
                "k_convention": "angular_rad_per_m",
                "formula": "ln P(k)=A-2zk ⇒ z=-slope/2",
                "n_points": n,
                "slope_lnP_per_rad_per_m": float(b),
                "slope_stderr": slope_se,
                "intercept": float(a),
                "depth_to_magnetic_source_m": depth if depth > 0 else None,
                "depth_stderr_m": depth_se if depth > 0 else None,
                "fit_rmse_lnP": rmse,
                "r_squared": r2,
                "rejected_reason": None
                if depth > 0 and math.isfinite(depth)
                else "Non-positive or non-finite depth from slope",
            }
        )

    accepted = [f for f in fits if f.get("ok") and f.get("depth_to_magnetic_source_m") is not None]
    depths = [float(f["depth_to_magnetic_source_m"]) for f in accepted]
    return {
        "operation": OPERATION_SPECTRAL_DEPTH,
        "ok": bool(accepted),
        "method": {
            "name": "Spector–Grant spectral depth",
            "formula": "ln P(k) ≈ A − 2 z k  ⇒  z = −slope/2 (k in rad/m, P = mean power)",
            "terminology": "depth_to_magnetic_sources",
            "not_automatically_basement": True,
            "references_method_names": [
                "Spector and Grant (1970) — radially averaged power spectrum depth estimation"
            ],
        },
        "bands": fits,
        "statistics": {
            "n_bands_configured": len(fits),
            "n_bands_accepted": len(accepted),
            "n_bands_rejected": len(fits) - len(accepted),
            "depth_m_min": min(depths) if depths else None,
            "depth_m_max": max(depths) if depths else None,
            "depth_m_mean": float(np.mean(depths)) if depths else None,
            "depth_m_median": float(np.median(depths)) if depths else None,
        },
        "limitations": [
            "Assumes ensemble of randomly distributed sources; single-source geology may bias z.",
            "Band selection is operator-configurable and changes estimated depth.",
            "Does not equal depth to crystalline basement without independent geology.",
            "Windowing / gridding artefacts can distort the spectrum at high k.",
        ],
        "scientific_validation_status": "NOT_VALIDATED",
        "software": SOFTWARE_ID,
        "software_version": SOFTWARE_VERSION,
    }


def _window_indices(ny: int, nx: int, window: int, step: int) -> list[tuple[int, int, int, int]]:
    half = window // 2
    out: list[tuple[int, int, int, int]] = []
    for r0 in range(half, ny - half, step):
        for c0 in range(half, nx - half, step):
            out.append((r0 - half, r0 + half + 1, c0 - half, c0 + half + 1))
    return out


def euler_deconvolution_3d(
    grid: np.ndarray,
    mask: np.ndarray,
    *,
    dx: float,
    dy: float,
    xmin: float,
    ymax: float,
    structural_index: float = 1.0,
    window: int = 7,
    step: int = 3,
    max_depth_m: float | None = None,
    min_accept: int = 20,
    nodata: float = -9999.0,
) -> dict[str, Any]:
    """Windowed 3D Euler deconvolution (Reid-style linear system).

    Solves for (x0, y0, z0, B) with fixed structural index SI:

        x0 Tx + y0 Ty + z0 Tz + SI B = x Tx + y Ty + z Tz + SI T

    Depth convention: z0 > 0 below the observation surface (metres).
    """
    from ssri_model.geological.magnetic_processing import (
        _horizontal_derivatives,
        _prepare_fft,
        _wavenumbers,
    )

    if window < 3 or window % 2 == 0:
        return {
            "operation": OPERATION_EULER,
            "ok": False,
            "error": "window must be an odd integer ≥ 3",
            "scientific_validation_status": "NOT_VALIDATED",
        }
    if structural_index < 0:
        return {
            "operation": OPERATION_EULER,
            "ok": False,
            "error": "structural_index must be ≥ 0",
            "scientific_validation_status": "NOT_VALIDATED",
        }

    dx_g, dy_g, valid, _ = _horizontal_derivatives(grid, mask, dx=dx, dy=dy, nodata=nodata)
    work, valid2, _ = _prepare_fft(grid, mask, nodata)
    valid = valid & valid2
    ny, nx = work.shape
    _, _, K = _wavenumbers(ny, nx, dy, dx)
    dz_g = np.real(np.fft.ifft2(np.fft.fft2(work) * K)).astype(np.float64)
    T = work.astype(np.float64)
    Tx = dx_g.astype(np.float64)
    Ty = dy_g.astype(np.float64)
    Tz = dz_g

    # Map coordinates: row 0 = north (ymax)
    rows = np.arange(ny)
    cols = np.arange(nx)
    X = xmin + (cols + 0.5) * dx
    Y = ymax - (rows + 0.5) * dy
    XX, YY = np.meshgrid(X, Y)
    ZZ = np.zeros_like(XX)  # observation plane z=0

    solutions: list[dict[str, Any]] = []
    rejected = 0
    depth_cap = float(max_depth_m) if max_depth_m and max_depth_m > 0 else max(dx, dy) * window * 20

    for r0, r1, c0, c1 in _window_indices(ny, nx, window, max(1, step)):
        m = valid[r0:r1, c0:c1]
        if int(np.count_nonzero(m)) < window * window * 0.6:
            rejected += 1
            continue
        tx = Tx[r0:r1, c0:c1][m]
        ty = Ty[r0:r1, c0:c1][m]
        tz = Tz[r0:r1, c0:c1][m]
        tt = T[r0:r1, c0:c1][m]
        xx = XX[r0:r1, c0:c1][m]
        yy = YY[r0:r1, c0:c1][m]
        zz = ZZ[r0:r1, c0:c1][m]
        # A [x0, y0, z0, B] = rhs
        A = np.column_stack([tx, ty, tz, np.full(tx.shape, structural_index)])
        rhs = xx * tx + yy * ty + zz * tz + structural_index * tt
        try:
            coef, *_ = np.linalg.lstsq(A, rhs, rcond=None)
        except np.linalg.LinAlgError:
            rejected += 1
            continue
        x0, y0, z0, _b = [float(v) for v in coef]
        depth = -z0  # positive downward
        if not math.isfinite(depth) or depth <= 0 or depth > depth_cap:
            rejected += 1
            continue
        # Solution should fall near the window
        cx = float(np.mean(xx))
        cy = float(np.mean(yy))
        if abs(x0 - cx) > window * dx or abs(y0 - cy) > window * dy:
            rejected += 1
            continue
        residual = float(np.sqrt(np.mean((A @ coef - rhs) ** 2)))
        amp = float(np.sqrt(np.mean(tt**2))) + 1e-12
        rel_resid = residual / amp
        # Reject poorly conditioned / high-residual windows
        try:
            svals = np.linalg.svd(A, compute_uv=False)
            cond = float(svals[0] / max(svals[-1], 1e-30))
        except np.linalg.LinAlgError:
            rejected += 1
            continue
        if cond > 1e8 or rel_resid > 0.5:
            rejected += 1
            continue
        solutions.append(
            {
                "x": x0,
                "y": y0,
                "depth_m": depth,
                "base_level": float(_b),
                "residual_rms": residual,
                "relative_residual": rel_resid,
                "condition_number": cond,
                "structural_index": structural_index,
            }
        )

    depths = [s["depth_m"] for s in solutions]
    ok = len(solutions) >= min_accept
    return {
        "operation": OPERATION_EULER,
        "ok": ok,
        "method": {
            "name": "3D Euler deconvolution",
            "formula": (
                "x0·∂T/∂x + y0·∂T/∂y + z0·∂T/∂z + SI·B = x·∂T/∂x + y·∂T/∂y + z·∂T/∂z + SI·T; "
                "depth = −z0 (z positive upward)"
            ),
            "structural_index": structural_index,
            "structural_index_note": (
                "SI is an assumption (0≈contact, 1≈sill/dyke, 2≈pipe, 3≈sphere for magnetics). "
                "No single SI is uniquely correct without geology."
            ),
            "window_cells": window,
            "step_cells": step,
            "terminology": "depth_to_magnetic_sources",
            "not_automatically_basement": True,
            "references_method_names": [
                "Reid et al. (1990) — Euler deconvolution of gravity and magnetic data"
            ],
        },
        "parameters": {
            "structural_index": structural_index,
            "window": window,
            "step": step,
            "max_depth_m": depth_cap,
            "min_accept": min_accept,
            "max_condition_number": 1e8,
            "max_relative_residual": 0.5,
        },
        "solutions": solutions,
        "n_accepted": len(solutions),
        "n_rejected": rejected,
        "statistics": {
            "depth_m_min": min(depths) if depths else None,
            "depth_m_max": max(depths) if depths else None,
            "depth_m_mean": float(np.mean(depths)) if depths else None,
            "depth_m_median": float(np.median(depths)) if depths else None,
            "depth_m_p10": float(np.percentile(depths, 10)) if depths else None,
            "depth_m_p90": float(np.percentile(depths, 90)) if depths else None,
            "depth_m_std": float(np.std(depths)) if depths else None,
        },
        "qc": {
            "ok": ok,
            "message": None
            if ok
            else f"Only {len(solutions)} accepted solutions (min_accept={min_accept}).",
        },
        "limitations": [
            "Structural index must match source geometry; wrong SI biases depth.",
            "Window size relative to source depth strongly affects solutions.",
            "Solutions are filtered by location, depth, residual and condition number.",
            "Not crystalline basement without independent geological control.",
        ],
        "scientific_validation_status": "NOT_VALIDATED",
        "software": SOFTWARE_ID,
        "software_version": SOFTWARE_VERSION,
        "grid_meta": {"xmin": xmin, "ymax": ymax, "dx_m": dx, "dy_m": dy},
    }


def euler_structural_index_comparison(
    grid: np.ndarray,
    mask: np.ndarray,
    *,
    dx: float,
    dy: float,
    xmin: float,
    ymax: float,
    structural_indices: list[float] | None = None,
    window: int = 7,
    step: int = 3,
    max_depth_m: float | None = None,
    nodata: float = -9999.0,
) -> dict[str, Any]:
    """Run Euler for several SI values and compare — never pick one as absolute truth."""
    indices = structural_indices or [0.0, 0.5, 1.0, 2.0]
    runs = []
    for si in indices:
        result = euler_deconvolution_3d(
            grid,
            mask,
            dx=dx,
            dy=dy,
            xmin=xmin,
            ymax=ymax,
            structural_index=float(si),
            window=window,
            step=step,
            max_depth_m=max_depth_m,
            min_accept=5,
            nodata=nodata,
        )
        # Drop bulky solution lists from comparison summary (kept in per-SI files by caller)
        runs.append(
            {
                "structural_index": float(si),
                "ok": result["ok"],
                "n_accepted": result["n_accepted"],
                "n_rejected": result["n_rejected"],
                "statistics": result["statistics"],
                "si_interpretation": {
                    0.0: "contact / step (approximate)",
                    0.5: "intermediate sheet-like",
                    1.0: "thin dyke / sill",
                    2.0: "vertical pipe / cylinder",
                    3.0: "sphere / dipole",
                }.get(float(si), "operator-selected SI"),
            }
        )
    return {
        "operation": "euler_structural_index_comparison",
        "comparison_mode": "side_by_side_not_combined",
        "note": (
            "Different SI values are mutually exclusive source models. "
            "Do not average depths across SI. Prefer the SI supported by geology."
        ),
        "runs": runs,
        "scientific_validation_status": "NOT_VALIDATED",
    }


def source_parameter_imaging(
    grid: np.ndarray,
    mask: np.ndarray,
    *,
    dx: float,
    dy: float,
    xmin: float,
    ymax: float,
    nodata: float = -9999.0,
    min_local_k: float = 1e-6,
    min_analytic_signal: float = 1e-6,
    max_depth_m: float | None = None,
) -> dict[str, Any]:
    """Thurston & Smith (1997) SPI via analytic-signal local phase.

    Local phase of the 3D analytic signal:

        φ = atan2(∂T/∂z, THG),  THG = sqrt((∂T/∂x)²+(∂T/∂y)²)

    Local wavenumber (rad/m):

        k = |∇φ|

    Contact / thin-edge depth:

        z = 1 / k

    This is the standard SPI contact solution. It is **not** a crystalline-basement
    map and is invalid for many source geometries (pipes, spheres, thick bodies).
    """
    from ssri_model.geological.magnetic_processing import (
        _horizontal_derivatives,
        _prepare_fft,
        _wavenumbers,
    )

    # Analytic-signal components from TMI (not a black-box TDR call)
    Tx, Ty, valid, _ = _horizontal_derivatives(grid, mask, dx=dx, dy=dy, nodata=nodata)
    work, valid2, _ = _prepare_fft(grid, mask, nodata)
    valid = valid & valid2
    ny, nx = work.shape
    _, _, K = _wavenumbers(ny, nx, dy, dx)
    Tz = np.real(np.fft.ifft2(np.fft.fft2(work) * K)).astype(np.float64)
    Tx64 = Tx.astype(np.float64)
    Ty64 = Ty.astype(np.float64)
    thg = np.sqrt(Tx64**2 + Ty64**2)
    analytic = np.sqrt(Tx64**2 + Ty64**2 + Tz**2)
    # Local phase of the analytic signal (= tilt derivative for potential fields)
    local_phase = np.arctan2(Tz, thg)
    dpx, dpy, valid3, _ = _horizontal_derivatives(
        local_phase.astype(np.float32), valid, dx=dx, dy=dy, nodata=nodata
    )
    valid = valid & valid3
    k_local = np.sqrt(dpx.astype(np.float64) ** 2 + dpy.astype(np.float64) ** 2)

    depth = np.full(grid.shape, nodata, dtype=np.float32)
    depth_cap = float(max_depth_m) if max_depth_m and max_depth_m > 0 else max(dx, dy) * 500
    use = (
        valid
        & (k_local >= min_local_k)
        & (analytic >= min_analytic_signal)
        & np.isfinite(k_local)
        & np.isfinite(analytic)
    )
    z = 1.0 / k_local
    use = use & (z > 0) & (z <= depth_cap) & np.isfinite(z)
    depth[use] = z[use].astype(np.float32)

    vals = depth[use]
    n_accepted = int(vals.size)
    n_rejected = int(np.count_nonzero(valid) - n_accepted)
    return {
        "operation": OPERATION_SPI,
        "ok": n_accepted > 0,
        "method": {
            "name": "Source Parameter Imaging (SPI)",
            "formula": (
                "φ=atan2(∂T/∂z, THG); k=|∇φ|; z=1/k  "
                "(Thurston & Smith 1997 contact / thin-edge solution)"
            ),
            "source_geometry_assumption": "contact_or_thin_edge_SI0",
            "terminology": "depth_to_magnetic_sources",
            "not_automatically_basement": True,
            "references_method_names": [
                "Thurston and Smith (1997) — Automatic conversion of magnetic data "
                "to depth, dip and susceptibility contrast using the SPI method"
            ],
        },
        "analytic_signal": {
            "definition": "AS=sqrt((dT/dx)^2+(dT/dy)^2+(dT/dz)^2)",
            "local_phase": "atan2(dT/dz, THG)",
            "local_wavenumber": "|∇ local_phase|",
        },
        "parameters": {
            "min_local_k_rad_per_m": min_local_k,
            "min_analytic_signal": min_analytic_signal,
            "max_depth_m": depth_cap,
        },
        "depth_grid": depth,
        "valid_mask": use,
        "n_accepted": n_accepted,
        "n_rejected": n_rejected,
        "statistics": {
            "depth_m_min": float(np.min(vals)) if n_accepted else None,
            "depth_m_max": float(np.max(vals)) if n_accepted else None,
            "depth_m_mean": float(np.mean(vals)) if n_accepted else None,
            "depth_m_median": float(np.median(vals)) if n_accepted else None,
            "depth_m_p10": float(np.percentile(vals, 10)) if n_accepted else None,
            "depth_m_p90": float(np.percentile(vals, 90)) if n_accepted else None,
        },
        "limitations": [
            "Contact/thin-edge assumption only; invalid for thick bodies, pipes, spheres.",
            "Noise amplifies local wavenumber and underestimates depth.",
            "Cells with weak analytic signal are rejected.",
            "Not crystalline basement without independent geological control.",
        ],
        "scientific_validation_status": "NOT_VALIDATED",
        "software": SOFTWARE_ID,
        "software_version": SOFTWARE_VERSION,
        "grid_meta": {"xmin": xmin, "ymax": ymax, "dx_m": dx, "dy_m": dy},
        "nodata": nodata,
    }


def compare_depth_methods(results: list[dict[str, Any]]) -> dict[str, Any]:
    """Side-by-side comparison — never averages incompatible estimators."""
    rows = []
    for r in results:
        stats = r.get("statistics") or {}
        rows.append(
            {
                "operation": r.get("operation"),
                "ok": bool(r.get("ok")),
                "n_accepted": r.get("n_accepted")
                if "n_accepted" in r
                else (r.get("statistics") or {}).get("n_bands_accepted"),
                "n_rejected": r.get("n_rejected")
                if "n_rejected" in r
                else (r.get("statistics") or {}).get("n_bands_rejected"),
                "depth_m_mean": stats.get("depth_m_mean"),
                "depth_m_median": stats.get("depth_m_median"),
                "depth_m_min": stats.get("depth_m_min"),
                "depth_m_max": stats.get("depth_m_max"),
                "method": (r.get("method") or {}).get("name"),
            }
        )
    return {
        "comparison_mode": "side_by_side_not_combined",
        "note": (
            "Depth estimators use different assumptions. Do not average spectral, "
            "Euler and SPI depths into a single basement surface."
        ),
        "rows": rows,
        "scientific_validation_status": "NOT_VALIDATED",
    }
