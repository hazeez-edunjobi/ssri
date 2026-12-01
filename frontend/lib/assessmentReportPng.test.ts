/**
 * Assessment PNG report layout — SYNTHETIC data only.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { buildAssessmentReportLines } from "./assessmentReportPng.ts";
import type { AssessResponse } from "./api";

const SYNTHETIC: AssessResponse = {
  assessment_id: "assess-6e8aed1dacebb6e2",
  hazard_profiles: [
    {
      hazard_type: "subsidence",
      status: "available",
      score: 0.51,
      gate_status: "evaluated",
      score_framing: "relative susceptibility ranking",
      primary_drivers: ["slope", "elevation"],
      credible_interval_80: null,
      credible_interval_95: null,
      uncertainty_intervals_available: false,
      uncertainty_unavailable_reason: "Checkpoint does not support MC dropout",
    },
    {
      hazard_type: "landslide",
      status: "available",
      score: 0.44,
      gate_status: "evaluated",
      primary_drivers: ["slope"],
    },
    {
      hazard_type: "sinkhole",
      status: "available",
      score: 0.39,
      gate_status: "evaluated",
    },
  ],
  explanation:
    "Relative susceptibility rankings only. Status NOT_VALIDATED.",
  model_version: "ssri-model",
  notes: [
    "assess_crs=EPSG:32631",
    "limitation=synthetic rehearsal checkpoint",
  ],
  request_id: "req-png-1",
  checkpoint_sha256: "B".repeat(64),
  checkpoint_dataset_name: "SYNTHETIC-300k-rehearsal",
  checkpoint_dataset_version: "synthetic-300k-1",
  is_fixture_checkpoint: true,
  domain_similarity_calibrated: false,
  channel_schema_version: "v1",
  channel_names: Array.from({ length: 13 }, (_, i) => `ch${i}`),
  checkpoint_id: "ssri-model-1c8de63cd3",
  conditioning_features: {
    geological_context: [
      {
        geo_id: "geo_f9f8c903b416",
        display_name: "Client survey",
        structural_orientation_theme:
          "Candidate magnetic lineaments trend ≈ NW–SE (circular mean 130°) n=9",
        scientific_validation_status: "NOT_VALIDATED",
      },
    ],
    layers: {
      overburden_thickness: {
        status: "unavailable",
        value: null,
        unit: "m (thickness; not depth-to-interface)",
        reason: "No independent overburden measurements",
      },
      lineament_density: {
        status: "available",
        value: 0.12,
        unit: "m/m²",
      },
      lineament_distance: {
        status: "available",
        value: 240,
        unit: "m",
      },
    },
  },
};

test("PNG report lines include scores, geology, provenance and omit unavailable CI text", () => {
  const lines = buildAssessmentReportLines({
    result: SYNTHETIC,
    locationLabel: "AOI 7.126064, 3.207899",
    point: { latitude: 7.126064, longitude: 3.207899 },
    projectedPoint: {
      crs: "EPSG:32631",
      x: 522000,
      y: 788000,
      axis_order: "easting_northing",
    },
  });
  const text = lines.map((l) => l.text).join("\n");
  assert.match(text, /assess-6e8aed1dacebb6e2/);
  assert.match(text, /7\.126064/);
  assert.match(text, /subsidence/i);
  assert.match(text, /landslide/i);
  assert.match(text, /sinkhole/i);
  assert.match(text, /relative ranking/i);
  assert.match(text, /NOT_VALIDATED/);
  assert.match(text, /SYNTHETIC-300k-rehearsal/);
  assert.match(text, /geo_f9f8c903b416|NW–SE|lineament/i);
  assert.match(text, /overburden/i);
  assert.match(text, /240|lineament_density|m\/m/);
  assert.doesNotMatch(text, /Confidence intervals unavailable/i);
  assert.doesNotMatch(text, /80% CI/);
  assert.doesNotMatch(text, /dashboard screenshot/i);
});
