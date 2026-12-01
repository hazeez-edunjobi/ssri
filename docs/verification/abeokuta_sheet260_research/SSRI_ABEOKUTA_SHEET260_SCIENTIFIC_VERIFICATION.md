# Abeokuta Sheet 260 — Scientific verification & research outputs

**Status:** Analysis executed on real catalogue dataset `geo_be00a34ad6f4`  
**Scientific validation:** `NOT_VALIDATED`  
**Terminology:** depth to magnetic sources (not crystalline basement)  
**Date:** 2026-12-01  

## 1. Methods verified

| Method | Convention / equation | Verdict |
|--------|----------------------|---------|
| FFT wavenumbers | `k = 2π · fftfreq(n, d=dx)` (rad/m) | Correct |
| FVD | `∂T/∂z ≈ IFFT(\|k\| · FFT(T))` | Correct |
| THG / THD | `sqrt((∂T/∂x)²+(∂T/∂y)²)` | Correct; THD is explicit alias |
| Analytic signal | `sqrt(Tx²+Ty²+Tz²)` with Fourier Tz | Correct |
| Tilt (TDR) | `atan2(Tz, THG)` | Correct |
| Spector–Grant | `ln P(k)=A−2zk` ⇒ `z=−slope/2` for angular k | Correct; cycles/m form `z=−s/(4π)` not mixed |
| 3D Euler | Reid system; depth=`−z0` (z up); multi-SI | Correct; residual + condition filters added |
| SPI | Thurston & Smith: `φ=atan2(Tz,THG)`, `k=\|∇φ\|`, `z=1/k` (contact) | Corrected to AS local-phase form |

SPI was previously described as `|∇TDR|` alone. It is now computed from analytic-signal components and documented as the contact/thin-edge SPI solution only.

## 2. Abeokuta survey QC (`geo_be00a34ad6f4`)

| Item | Value |
|------|-------|
| File | `sheet_260_Abeokuta.csv` |
| SHA-256 | `a9a10bc5d72c38d6ec7374b1f42cdb9b08e6a110604a4942867d62e3db434ed1` |
| Measurement | `total_magnetic_intensity` (nT) |
| Source CRS | EPSG:32632 |
| Processing CRS | EPSG:32631 |
| Validation | `validated` |
| Grid | 553×554 @ **100 m** |
| Valid cells | 305 067 / 306 362 |
| TMI range | −212.8 – 221.5 nT (mean 58.7 nT) |
| WGS84 bbox | 2.994–3.505°E, 6.995–7.506°N |
| Depth suitability | **PASS** |

Original CSV was not modified.

## 3. Lineament statistics (actual)

| Metric | Value |
|--------|-------|
| n candidates | **72** |
| Circular mean azimuth | **81.0°** (≈ E) |
| Dominant 15° bin | **90–105°** (19 features) |
| Length min / median / mean / max | 500 / 1 183 / 2 334 / 15 773 m |
| Total length | 168 038 m |

Publication NE–SW theme is **not** dominant in this extraction; report that disagreement honestly. Candidates are **not** confirmed faults.

## 4. Spectral depth (actual)

| Band | Depth (m) | R² | σ_z (m) | n bins |
|------|-----------|----|---------|--------|
| deep | **221.2** | 0.981 | 7.4 | 19 |
| shallow | **38.3** | 0.955 | 2.0 | 19 |
| very_shallow | **70.6** | **0.518** (weak) | 21.5 | 12 |

Deep and shallow populations are reported separately. The very-shallow band fit is weak (R²≈0.52) and should not be over-interpreted.

## 5. Euler by structural index (actual)

| SI | Model | Accepted | Rejected | Median depth (m) | Mean (m) | P10–P90 (m) |
|----|-------|----------|----------|------------------|----------|-------------|
| 0.0 | contact | **0** | 18 769 | — | — | — |
| 0.5 | sheet-like | 5 380 | 13 389 | **60.9** | 111.2 | 9.0–247.4 |
| 1.0 | dyke/sill | 2 032 | 16 737 | **72.3** | 149.2 | 9.2–355.8 |
| 2.0 | pipe | 911 | 17 858 | **157.0** | 248.5 | 19.3–607.1 |

SI=0 produced no accepted solutions under residual/condition filters. No single SI is asserted as uniquely correct.

## 6. SPI (actual; contact assumption)

| Metric | Value |
|--------|-------|
| Accepted cells | 304 809 |
| Rejected | 258 |
| Median depth | **246.8 m** |
| Mean depth | 373.3 m |
| P10–P90 | 112.9 – 711.9 m |

SPI depths are systematically deeper than spectral/Euler medians — expected disagreement under different assumptions; **do not average**.

## 7. Files generated

Under `data/outputs/geological/datasets/geo_be00a34ad6f4/working/derived/`:

- Maps / GeoTIFF: `tmi_grid.tif`, `rte.tif`, `gaussian.tif`, `analytic_signal.tif`, `first_vertical_derivative.tif`, `first_horizontal_derivative.tif`, `total_horizontal_derivative.tif`, `tilt_derivative.tif`, `depth/spi_depth.tif` (+ PNG previews)
- Lineaments: `lineaments/candidate_lineaments.geojson`, `candidate_lineaments.csv`
- Spectrum: `raps.json`, `raps_preview.png`
- Depth: `depth/spectral_depth.json`, `euler_solutions.json`, `euler_si_comparison.json`, `spi_summary.json`, `depth_comparison.json`, `abeokuta_research_report.html`

Verification bundle:

- `docs/verification/abeokuta_sheet260_research/abeokuta_sheet260_research_report.html`
- `docs/verification/abeokuta_sheet260_research/abeokuta_sheet260_verification_summary.json`

## 8. Web application

Dataset detail `/geological/geo_be00a34ad6f4` exposes Map Explorer, `GeophysicalResearchAnalysis` (depth controls, rose diagram, comparison table), product downloads, and research HTML/print PDF. Depth APIs:

- `POST /api/v1/geological/datasets/{id}/magnetic/depth-analysis`
- `POST /api/v1/geological/datasets/{id}/depth-surface` (independent observations only)

Assess / training / 13-channel contract / `NOT_VALIDATED` unchanged. Magnetic-source depths are **not** injected into hazard inference.

## 9. Remaining limitations

- No Hann window; NoData mean-filled for FFT
- 100 m grid limits short-wavelength structure
- SI=0 Euler empty after QC filters
- Very-shallow spectral band poor R²
- No borehole / crystalline-basement ground truth
- Overburden thickness **cannot** be derived from TMI alone
- WGS84 lineament overlay still survey-CRS only
- Cross-sections not implemented
- Production deploy not performed

## 10. Deployment requirements

1. Ship API + frontend together  
2. Confirm `/health` and `/ready`  
3. Smoke on `geo_be00a34ad6f4`: open detail → Map Explorer → Research analysis → downloads → report  
4. Do not promote depth products into Stage 2.5 inference without a separate approved model change  

**Basement conclusion:** Magnetic-source depths from Sheet 260 are available and internally inconsistent across methods as expected. **Crystalline basement depth and sedimentary overburden cannot be established from this magnetic survey alone.**
