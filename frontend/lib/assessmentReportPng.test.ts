/**
 * Assessment PNG report layout — SYNTHETIC data only.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildAssessmentReportBlocks,
  buildAssessmentReportLines,
  describeCheckpointProvenance,
} from "./assessmentReportPng.ts";
import type { AssessResponse } from "./api";

const SYNTHETIC: AssessResponse = {
  assessment_id: "assess-47d0e7901bc95576",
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
  is_fixture_checkpoint: false,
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
          "Candidate magnetic lineaments trend ≈ NW–SE (circular mean 130°) n=72",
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
        value: 0,
        unit: "m_per_m2",
        reason:
          "No lineament length intersects the 500 m × 500 m window centred on the AOI",
      },
      lineament_distance: {
        status: "available",
        value: 240,
        unit: "m",
      },
    },
  },
};

test("provenance separates synthetic corpus from demo fixture flag", () => {
  const prov = describeCheckpointProvenance(SYNTHETIC);
  assert.equal(prov.fixtureE2e, false);
  assert.equal(prov.syntheticCorpus, true);
  assert.equal(prov.checkpointId, "ssri-model-1c8de63cd3");
  assert.match(prov.corpusLabel, /SYNTHETIC-300k-rehearsal/);
});

test("PNG report blocks include scores, geology, provenance and omit unavailable CI text", () => {
  const blocks = buildAssessmentReportBlocks({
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
  const text = blocks
    .flatMap((b) => {
      if (b.kind === "scoreRow") {
        return b.hazards.map((h) => `${h.name}:${h.scoreText}`);
      }
      if (b.kind === "spacer" || b.kind === "mapSlot") return [];
      return [b.text];
    })
    .join("\n");
  assert.match(text, /assess-47d0e7901bc95576/);
  assert.match(text, /7\.126064/);
  assert.match(text, /subsidence/i);
  assert.match(text, /landslide/i);
  assert.match(text, /sinkhole/i);
  assert.match(text, /NOT_VALIDATED/);
  assert.match(text, /SYNTHETIC-300k-rehearsal/);
  assert.match(text, /ssri-model-1c8de63cd3/);
  assert.match(text, /synthetic/i);
  assert.match(text, /Checkpoint: ssri-model-1c8de63cd3/);
  assert.match(text, /Domain similarity calibrated: no/);
  assert.match(text, /geo_f9f8c903b416|NW–SE|lineament/i);
  assert.match(text, /overburden/i);
  assert.match(text, /240|lineament|m_per_m2|500 m/);
  assert.equal((text.match(/NOT_VALIDATED/g) || []).length, 1);
  assert.doesNotMatch(text, /Confidence intervals unavailable/i);
  assert.doesNotMatch(text, /80% CI/);
  assert.doesNotMatch(text, /E2E \/ demo fixture checkpoint flag/);
  assert.doesNotMatch(text, /Fixture \/ synthetic checkpoint: no/);
  assert.doesNotMatch(text, /\bContributing features\b/i);
  assert.doesNotMatch(text, /\(low\)|\(moderate\)|\(high\)/i);
  assert.doesNotMatch(text, /\bLow\b|\bModerate\b|\bHigh\b/);
  assert.doesNotMatch(text, /attribution and uncertainty outputs/i);
  assert.match(text, /gradient magnitude|Input-channel gradient salience/i);
  assert.match(text, /relative susceptibility|ranking/i);
  assert.ok(blocks.some((b) => b.kind === "scoreRow"));
});

test("legacy lines helper still surfaces assessment id", () => {
  const lines = buildAssessmentReportLines({
    result: SYNTHETIC,
    locationLabel: null,
  });
  assert.ok(lines.some((l) => /assess-47d0e7901bc95576/.test(l.text)));
});
