"""Run verified magnetic depth + structure analysis on Abeokuta Sheet 260.

Uses the existing catalogue dataset (does not modify the original CSV).
Writes numerical results under working/derived/depth/ and a verification bundle
under docs/verification/abeokuta_sheet260_research/.
"""

from __future__ import annotations

import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "model" / "src"))

from ssri_model.geological.magnetic_depth_estimation import (  # noqa: E402
    assess_grid_suitability,
    compare_depth_methods,
    euler_structural_index_comparison,
    source_parameter_imaging,
    spector_grant_depth_from_raps,
)
from ssri_model.geological.magnetic_lineament_extraction import (  # noqa: E402
    orientation_statistics,
)
from ssri_model.geological.magnetic_processing import (  # noqa: E402
    OPERATION_THD,
    run_magnetic_operation,
    write_geotiff,
    write_preview_png,
    write_raps_chart_png,
)
from ssri_model.geological.service import GeologicalService  # noqa: E402
from ssri_model.geological.storage import GeologicalStorage  # noqa: E402

GEO_ID = "geo_be00a34ad6f4"
OUTPUT_ROOT = ROOT / "data" / "outputs"
VERIFY_DIR = ROOT / "docs" / "verification" / "abeokuta_sheet260_research"


def _utc() -> str:
    return datetime.now(timezone.utc).isoformat()


def main() -> int:
    storage = GeologicalStorage(OUTPUT_ROOT)
    svc = GeologicalService(storage)
    record = storage.get(GEO_ID)

    derived = storage.dataset_dir(GEO_ID) / "working" / "derived"
    depth_dir = derived / "depth"
    depth_dir.mkdir(parents=True, exist_ok=True)
    VERIFY_DIR.mkdir(parents=True, exist_ok=True)

    npz = derived / "tmi_grid_arrays.npz"
    if not npz.exists():
        print("Processing TMI grid at 100 m…")
        svc.process_tmi(GEO_ID, resolution=100.0)
        record = storage.get(GEO_ID)

    data = np.load(npz)
    grid = data["grid"]
    mask = data["mask"].astype(bool)
    dx = float(data["dx"][0])
    dy = float(data["dy"][0])
    xmin = float(data["xmin"][0])
    ymax = float(data["ymax"][0])
    nd = float(data["nodata"][0]) if "nodata" in data.files else -9999.0

    suitability = assess_grid_suitability(grid, mask, dx=dx, dy=dy)
    qc = {
        "geo_id": GEO_ID,
        "display_name": record.display_name,
        "original_filename": record.original_filename,
        "content_sha256": record.content_sha256,
        "measurement_type": record.measurement_type,
        "source_crs": record.crs,
        "processing_crs": record.working_crs,
        "units": record.units,
        "validation_status": record.validation_status,
        "grid": {
            "shape": list(grid.shape),
            "dx_m": dx,
            "dy_m": dy,
            "xmin": xmin,
            "ymax": ymax,
            "n_valid": int(np.count_nonzero(mask)),
            "n_total": int(grid.size),
            "tmi_min": float(np.nanmin(grid[mask])),
            "tmi_max": float(np.nanmax(grid[mask])),
            "tmi_mean": float(np.nanmean(grid[mask])),
        },
        "suitability": suitability,
        "display_bbox_wgs84": (record.provenance or {}).get("display_bbox_wgs84"),
        "at": _utc(),
    }

    # Ensure THD product exists (alias of THG)
    thd_tif = derived / f"{OPERATION_THD}.tif"
    if not thd_tif.exists():
        product, meta = run_magnetic_operation(
            OPERATION_THD, grid, mask, dx=dx, dy=dy, params={}, nodata=nd
        )
        gmeta = {
            "xmin": xmin,
            "ymax": ymax,
            "resolution_x_m": dx,
            "resolution_y_m": dy,
            "resolution": dx,
            "dx_m": dx,
            "dy_m": dy,
        }
        write_geotiff(
            thd_tif,
            product,
            gmeta,
            crs=record.working_crs or "EPSG:32631",
            nodata=nd,
            tags={"OPERATION": OPERATION_THD},
        )
        write_preview_png(
            derived / f"{OPERATION_THD}_preview.png",
            product,
            mask & np.isfinite(product),
            title="Total horizontal derivative (THD/THG) [nT/m]",
            cmap="inferno",
            units="nT/m",
        )
        (depth_dir / "thd_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    # Spectral depth with explicit deep/shallow bands
    raps_path = derived / "raps.json"
    if raps_path.exists():
        raps = json.loads(raps_path.read_text(encoding="utf-8"))
    else:
        from ssri_model.geological.magnetic_processing import radially_averaged_power_spectrum

        raps, _ = radially_averaged_power_spectrum(grid, mask, dx=dx, dy=dy, nodata=nd)
        raps_path.write_text(json.dumps(raps, indent=2), encoding="utf-8")
        write_raps_chart_png(derived / "raps_preview.png", raps)

    k = np.asarray(raps["wavenumber_rad_per_m"], dtype=float)
    k_pos = k[np.isfinite(k) & (k > 0)]
    k10, k40, k70, k90 = [float(np.percentile(k_pos, p)) for p in (10, 40, 70, 90)]
    spectral = spector_grant_depth_from_raps(
        raps,
        bands=[
            {"name": "deep_band", "k_min": k10, "k_max": k40},
            {"name": "shallow_band", "k_min": k40, "k_max": k70},
            {"name": "very_shallow_band", "k_min": k70, "k_max": k90},
        ],
        min_points_per_band=4,
    )
    raps = {**raps, "depth_interpretation": spectral}
    raps_path.write_text(json.dumps(raps, indent=2), encoding="utf-8")
    (depth_dir / "spectral_depth.json").write_text(
        json.dumps(spectral, indent=2), encoding="utf-8"
    )

    # Euler multi-SI
    si_cmp = euler_structural_index_comparison(
        grid,
        mask,
        dx=dx,
        dy=dy,
        xmin=xmin,
        ymax=ymax,
        structural_indices=[0.0, 0.5, 1.0, 2.0],
        window=7,
        step=4,
        max_depth_m=8000.0,
        nodata=nd,
    )
    (depth_dir / "euler_si_comparison.json").write_text(
        json.dumps(si_cmp, indent=2), encoding="utf-8"
    )

    # Primary Euler at SI=1 with solutions (subsample for file size)
    from ssri_model.geological.magnetic_depth_estimation import euler_deconvolution_3d

    euler = euler_deconvolution_3d(
        grid,
        mask,
        dx=dx,
        dy=dy,
        xmin=xmin,
        ymax=ymax,
        structural_index=1.0,
        window=7,
        step=4,
        max_depth_m=8000.0,
        min_accept=10,
        nodata=nd,
    )
    # Keep up to 5000 solutions
    if len(euler["solutions"]) > 5000:
        euler["solutions"] = euler["solutions"][:5000]
        euler["solutions_truncated"] = True
    (depth_dir / "euler_solutions.json").write_text(json.dumps(euler, indent=2), encoding="utf-8")

    # SPI (analytic-signal local phase)
    spi = source_parameter_imaging(
        grid,
        mask,
        dx=dx,
        dy=dy,
        xmin=xmin,
        ymax=ymax,
        nodata=nd,
        max_depth_m=8000.0,
    )
    depth_grid = spi.pop("depth_grid")
    valid_mask = spi.pop("valid_mask")
    gmeta = {
        "xmin": xmin,
        "ymax": ymax,
        "resolution_x_m": dx,
        "resolution_y_m": dy,
        "resolution": dx,
        "dx_m": dx,
        "dy_m": dy,
    }
    write_geotiff(
        depth_dir / "spi_depth.tif",
        depth_grid,
        gmeta,
        crs=record.working_crs or "EPSG:32631",
        nodata=nd,
        tags={"LAYER": "spi_depth_to_magnetic_source", "ASSUMPTION": "contact"},
    )
    write_preview_png(
        depth_dir / "spi_depth_preview.png",
        depth_grid,
        valid_mask,
        title="SPI depth to magnetic sources (m) — contact assumption",
        cmap="viridis_r",
        units="m",
    )
    (depth_dir / "spi_summary.json").write_text(json.dumps(spi, indent=2), encoding="utf-8")

    comparison = compare_depth_methods([spectral, euler, spi])
    (depth_dir / "depth_comparison.json").write_text(
        json.dumps(comparison, indent=2), encoding="utf-8"
    )

    # Lineament statistics
    geojson_path = derived / "lineaments" / "candidate_lineaments.geojson"
    lineament_stats = None
    if geojson_path.exists():
        gj = json.loads(geojson_path.read_text(encoding="utf-8"))
        lineament_stats = orientation_statistics(gj.get("features") or [])
        # Ensure CSV exists
        csv_path = derived / "lineaments" / "candidate_lineaments.csv"
        if not csv_path.exists():
            with csv_path.open("w", encoding="utf-8", newline="") as fh:
                fh.write(
                    "id,index,length_m,azimuth_deg,x_start,y_start,x_end,y_end,scientific_class\n"
                )
                for feat in gj.get("features") or []:
                    props = feat.get("properties") or {}
                    coords = (feat.get("geometry") or {}).get("coordinates") or []
                    x0 = y0 = x1 = y1 = ""
                    if coords:
                        x0, y0 = coords[0][0], coords[0][1]
                        x1, y1 = coords[-1][0], coords[-1][1]
                    fh.write(
                        f"{props.get('id','')},{props.get('index','')},"
                        f"{props.get('length_m','')},{props.get('azimuth_deg','')},"
                        f"{x0},{y0},{x1},{y1},candidate_magnetic_lineament\n"
                    )

    # Persist via service path for catalogue consistency
    record2, report = svc.run_depth_analysis(
        GEO_ID,
        methods=["spectral_depth", "euler_deconvolution", "source_parameter_imaging"],
        structural_index=1.0,
        euler_window=7,
        euler_step=4,
        max_depth_m=8000.0,
        spectral_bands=[
            {"name": "deep_band", "k_min": k10, "k_max": k40},
            {"name": "shallow_band", "k_min": k40, "k_max": k70},
            {"name": "very_shallow_band", "k_min": k70, "k_max": k90},
        ],
    )

    # Build research HTML with real numbers
    def fmt(v: object, ndigits: int = 1) -> str:
        if isinstance(v, (int, float)) and math.isfinite(float(v)):
            return f"{float(v):.{ndigits}f}"
        return "—"

    spectral_rows = "".join(
        f"<tr><td>{b.get('name')}</td><td>{fmt(b.get('depth_to_magnetic_source_m'))}</td>"
        f"<td>{fmt(b.get('r_squared'), 3)}</td><td>{fmt(b.get('depth_stderr_m'))}</td>"
        f"<td>{b.get('n_points')}</td><td>{'ok' if b.get('ok') else b.get('rejected_reason')}</td></tr>"
        for b in spectral.get("bands") or []
    )
    euler_rows = "".join(
        f"<tr><td>{r.get('structural_index')}</td><td>{r.get('si_interpretation')}</td>"
        f"<td>{r.get('n_accepted')}</td><td>{r.get('n_rejected')}</td>"
        f"<td>{fmt((r.get('statistics') or {}).get('depth_m_median'))}</td>"
        f"<td>{fmt((r.get('statistics') or {}).get('depth_m_mean'))}</td>"
        f"<td>{fmt((r.get('statistics') or {}).get('depth_m_p10'))}–"
        f"{fmt((r.get('statistics') or {}).get('depth_m_p90'))}</td></tr>"
        for r in si_cmp.get("runs") or []
    )
    rose = lineament_stats.get("rose_bins_15deg") if lineament_stats else []
    rose_rows = "".join(
        f"<tr><td>{b['bin_start_deg']}–{b['bin_end_deg']}</td><td>{b['count']}</td></tr>"
        for b in (rose or [])
    )

    length_stats = (lineament_stats or {}).get("length_m") or {}
    euler_stats = euler.get("statistics") or {}
    spi_stats = spi.get("statistics") or {}
    appendix = json.dumps(
        {
            "qc": qc,
            "spectral_statistics": spectral.get("statistics"),
            "euler_si": si_cmp,
            "spi_statistics": spi_stats,
            "lineament_stats": lineament_stats,
        },
        indent=2,
    )
    html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/>
<title>Abeokuta Sheet 260 — Geophysical research verification</title>
<style>
body{{font-family:Georgia,serif;margin:28px;color:#1f2a24;line-height:1.45}}
h1,h2{{border-bottom:1px solid #c9d4c0;padding-bottom:.25rem}}
table{{border-collapse:collapse;width:100%;margin:.5rem 0}}
th,td{{border:1px solid #d7e0cf;padding:.35rem .5rem;text-align:left;font-size:.92rem}}
th{{background:#eef3ea}}
.badge{{display:inline-block;border:1px solid #c9d4c0;padding:.2rem .55rem;border-radius:999px;font-size:.8rem}}
.muted{{color:#5c6b5f}}
@media print{{body{{margin:12mm}}}}
</style></head><body>
<p class="badge">NOT_VALIDATED · depth to magnetic sources · Sheet 260</p>
<h1>{record.display_name}</h1>
<p class="muted">geo_id={GEO_ID} · generated {_utc()} · CRS source {record.crs} → processing {record.working_crs} · grid {dx:g}×{dy:g} m</p>

<h2>1. Dataset QC</h2>
<ul>
<li>Original file: {record.original_filename} (sha256 {record.content_sha256})</li>
<li>Measurement: {record.measurement_type} [{record.units}]</li>
<li>Validation: {record.validation_status}</li>
<li>Grid: {grid.shape[1]}×{grid.shape[0]} cells · valid {qc['grid']['n_valid']}/{qc['grid']['n_total']}</li>
<li>TMI range: {fmt(qc['grid']['tmi_min'])} – {fmt(qc['grid']['tmi_max'])} nT (mean {fmt(qc['grid']['tmi_mean'])} nT)</li>
<li>WGS84 display bbox: {qc.get('display_bbox_wgs84')}</li>
<li>Depth suitability: {'PASS' if suitability['suitable'] else 'BLOCKED'} — warnings: {suitability.get('warnings') or 'none'}</li>
</ul>

<h2>2. Methodology (equations)</h2>
<ul>
<li>Spector–Grant (angular k): ln P(k)=A−2zk ⇒ z=−slope/2. Cycles/m form would use z=−s_f/(4π); conventions are not mixed.</li>
<li>Euler: x0 Tx+y0 Ty+z0 Tz+SI B = x Tx+y Ty+z Tz+SI T; depth=−z0 (z up). SI compared at 0, 0.5, 1, 2.</li>
<li>SPI (Thurston &amp; Smith 1997): φ=atan2(Tz,THG); k=|∇φ|; z=1/k (contact assumption only).</li>
<li>Lineaments: candidate magnetic ridges — not confirmed faults.</li>
</ul>

<h2>3. Candidate lineaments</h2>
<p>n={(lineament_stats or {}).get('n_lineaments', '—')};
circular mean azimuth={(lineament_stats or {}).get('circular_mean_azimuth_deg', '—')}°;
length mean={fmt(length_stats.get('mean'))} m;
median={fmt(length_stats.get('median'))} m;
total={fmt(length_stats.get('total'))} m.</p>
<table><tr><th>Azimuth bin (°)</th><th>Count</th></tr>{rose_rows or '<tr><td colspan="2">No rose data</td></tr>'}</table>

<h2>4. Spectral depth (depth to magnetic sources)</h2>
<table><tr><th>Band</th><th>Depth (m)</th><th>R²</th><th>σ_z (m)</th><th>n bins</th><th>Status</th></tr>
{spectral_rows}</table>
<p class="muted">These are magnetic-source depths from spectral slopes — not crystalline basement or sedimentary thickness.</p>

<h2>5. Euler depth by structural index</h2>
<table><tr><th>SI</th><th>Interpretation</th><th>Accepted</th><th>Rejected</th><th>Median (m)</th><th>Mean (m)</th><th>P10–P90 (m)</th></tr>
{euler_rows}</table>
<p class="muted">Primary solution file uses SI=1 (accepted={euler.get('n_accepted')}, rejected={euler.get('n_rejected')}, median={fmt(euler_stats.get('depth_m_median'))} m). SI values are alternative models — do not average.</p>

<h2>6. SPI (contact assumption)</h2>
<p>Accepted cells={spi.get('n_accepted')}; rejected={spi.get('n_rejected')};
median={fmt(spi_stats.get('depth_m_median'))} m;
mean={fmt(spi_stats.get('depth_m_mean'))} m;
P10–P90={fmt(spi_stats.get('depth_m_p10'))}–{fmt(spi_stats.get('depth_m_p90'))} m.</p>
<p class="muted">SPI map: working/derived/depth/spi_depth.tif — contact/thin-edge only.</p>

<h2>7. Method comparison (not combined)</h2>
<ul>
<li>Spectral deep/shallow bands and Euler SI suite disagree or agree only partially; they must not be averaged into one basement depth.</li>
<li>Independent geology is required to interpret magnetic-source depths as magnetic basement or crystalline basement.</li>
<li>Overburden thickness cannot be derived from TMI alone in this study.</li>
</ul>

<h2>8. Products</h2>
<ul>
<li>GeoTIFFs: tmi_grid, rte, gaussian, analytic_signal, first_vertical_derivative, first_horizontal_derivative, total_horizontal_derivative, tilt_derivative, spi_depth</li>
<li>Lineaments: candidate_lineaments.geojson / .csv</li>
<li>RAPS: raps.json + raps_preview.png</li>
<li>Depth JSON: spectral_depth.json, euler_solutions.json, euler_si_comparison.json, spi_summary.json, depth_comparison.json</li>
</ul>

<h2>9. Limitations</h2>
<ul>
<li>scientific_validation_status = NOT_VALIDATED</li>
<li>No Hann window on FFT; mean-fill of NoData for Fourier ops</li>
<li>100 m grid limits short-wavelength resolution</li>
<li>No independent borehole/basement control in this run</li>
<li>Not injected into live 13-channel hazard inference</li>
</ul>

<details><summary>Technical appendix</summary>
<pre>{appendix}</pre>
</details>
<p class="muted">Print → Save as PDF for a publication draft.</p>
</body></html>"""

    report_path = VERIFY_DIR / "abeokuta_sheet260_research_report.html"
    report_path.write_text(html, encoding="utf-8")
    # Also copy into dataset derived for UI download
    (depth_dir / "abeokuta_research_report.html").write_text(html, encoding="utf-8")

    summary = {
        "geo_id": GEO_ID,
        "at": _utc(),
        "qc": qc,
        "lineament_statistics": lineament_stats,
        "spectral_depth": spectral,
        "euler_si_comparison": si_cmp,
        "euler_primary_si1": {
            "n_accepted": euler.get("n_accepted"),
            "n_rejected": euler.get("n_rejected"),
            "statistics": euler.get("statistics"),
        },
        "spi": spi,
        "comparison": comparison,
        "report_html": str(report_path.relative_to(ROOT)),
        "service_depth_report_ok": bool(report.get("comparison")),
        "scientific_validation_status": "NOT_VALIDATED",
        "terminology": "depth_to_magnetic_sources",
        "not_crystalline_basement": True,
        "overburden_from_tmi": False,
    }
    (VERIFY_DIR / "abeokuta_sheet260_verification_summary.json").write_text(
        json.dumps(summary, indent=2), encoding="utf-8"
    )
    print(json.dumps({"ok": True, "report": str(report_path), "geo_id": GEO_ID}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
