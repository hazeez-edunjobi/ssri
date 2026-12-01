# SSRI — Client dataset-driven geophysical research acceptance

**Date:** 2026-12-01  
**Science status:** `NOT_VALIDATED` (unchanged)  
**Scope:** Arbitrary client TMI surveys through the Geological workspace (Abeokuta Sheet 260 = regression reference only).

---

## Required input schema (point-grid CSV)

| Field | Requirement |
|-------|-------------|
| Format | CSV (delimiter auto-detected). Original file stored under `original/` and never overwritten by processing. |
| Coordinates | Two numeric columns (typically `X`,`Y` or easting/northing). Declared on detail page. |
| Measurement | One numeric column (typically `Z`). For magnetic surveys declare `measurement_type=total_magnetic_intensity`. |
| Units | Declared (TMI typically `nT`). Not inferred from TMI→depth/elevation. |
| CRS | Declared EPSG source CRS required. Processing CRS optional (`working_crs`); defaults to source for non-Abeokuta surveys. |
| Geomagnetic params | Inclination/declination required for RTE; never silently inherited from Abeokuta unless the Abeokuta preset/provenance applies. |
| Independent depth | Separate uploads with `depth_to_bedrock` or `overburden_thickness` — not derived from TMI. |

Validation covers duplicates, missing/invalid values, grid regularity/spacing, extent, and sampling density. Unsupported analyses stay disabled with an explicit reason.

---

## Gaps closed in this pass

1. **Generic TMI gridding did not write `tmi_grid_arrays.npz`** → magnetic derivatives/depth failed for non-Abeokuta surveys. Fixed: `process_tmi_to_grid` uses scatter-bin + NPZ + preview.
2. **Any EPSG:32632 CRS triggered the Abeokuta pipeline** → now gated on Abeokuta preset id or filename heuristic only.
3. **`merge_magnetic_params` defaulted to Abeokuta I/D** → neutral defaults; RTE fail-closed without declared I/D.
4. **No single dataset-scoped research entrypoint** → `POST /api/v1/geological/datasets/{geo_id}/magnetic/research-workflow` + FE “full workflow”.
5. **Failed mid-workflow could leave status `processed`** → research workflow now persists `processing_failed` with step log on abort.
6. **Hardcoded “Sheet 260” preview title** → uses dataset display name.

---

## Acceptance evidence (two datasets)

### A. Abeokuta Sheet 260 (`geo_be00a34ad6f4`)

Reference regression case. Existing derived products under operator storage remain readable. Pipeline uses Abeokuta publication params only when preset/provenance is present. Original CSV is not overwritten.

### B. Synthetic client UTM survey (labelled synthetic)

Fixture builder in `model/tests/test_client_research_workflow_acceptance.py` (40×40 @ 50 m, distinct coordinates/TMI from Abeokuta).

Automated gate:

```bash
cd model
poetry run pytest tests/test_client_research_workflow_acceptance.py -q
```

Demonstrates: create → upload → declare → validate → research-workflow → GeoTIFF/PNG/JSON products → depth comparison → original immutable → no `geo_be00a34ad6f4` leakage into derived paths → reload persistence.

**Synthetic results are test fixtures only — never present as a real field campaign.**

---

## Isolation / persistence / contracts

| Check | Result |
|-------|--------|
| Results scoped by `geo_id` under `working/derived/` | Pass |
| Original upload immutable on re-run | Pass |
| Processing history / research_workflow on record | Pass |
| Auth / `/api/v1/geological` prefix preserved | Pass (no contract break) |
| Depth/lineaments not injected into live assess | Pass |
| Multi-tenant private catalogues | **Not implemented** — shared operator catalogue; `created_by_key_id` is audit-only. Dataset path isolation is the product boundary today. |

---

## Deployment sequence (do not run without approval)

1. Confirm `model` tests green (`test_client_research_workflow_acceptance`, magnetic depth, geological ingest).
2. Confirm `frontend` typecheck/lint/build.
3. Deploy API + worker with existing `output_root` so Abeokuta `geo_be00a34ad6f4` storage paths remain.
4. Smoke: upload synthetic → research-workflow → open `/geological/{id}` → export HTML report.
5. Smoke: open Abeokuta detail → confirm prior products still load.
6. No production deploy without explicit approval.

---

## Remaining limitations

- Shared-operator geological catalogue (not per-client private tenancy).
- SPI / Euler suitability still survey-dependent; unsuitable cases return reasons, not fabricated depths.
- Scientific status remains `NOT_VALIDATED`; software acceptance ≠ geological validation.
- RTE requires operator-declared inclination/declination for non-Abeokuta surveys.
