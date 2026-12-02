/**
 * Live dashboard assessment result presentation — SYNTHETIC API payload only.
 * Verifies scores match the API response, honest evidence states, single
 * uncertainty/disclaimer statements, and no visible NOT_VALIDATED enum.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { AssessResponse } from "./api.ts";
import {
  buildAssessResultView,
  PRELIMINARY_ASSESSMENT_LABEL,
  SHARED_SCORE_STATEMENT,
  UNCERTAINTY_UNAVAILABLE_STATEMENT,
} from "./assessResultPresentation.ts";
import { buildConditioningGroups } from "./conditioning.ts";

const SYNTHETIC: AssessResponse = {
  assessment_id: "assess-liveresult001",
  hazard_profiles: [
    {
      hazard_type: "subsidence",
      susceptibility_score: 0.588,
      credible_interval_80: null,
      credible_interval_95: null,
      uncertainty_intervals_available: false,
      uncertainty_unavailable_reason:
        "Checkpoint has no active stochastic dropout modules; MC credible intervals are unavailable.",
      confidence_tier: "Low",
      primary_drivers: ["relative_relief", "ndvi"],
      scientific_validation_status: "NOT_VALIDATED",
    },
    {
      hazard_type: "landslide",
      susceptibility_score: 0.524,
      credible_interval_80: null,
      credible_interval_95: null,
      uncertainty_intervals_available: false,
      uncertainty_unavailable_reason:
        "Checkpoint has no active stochastic dropout modules; MC credible intervals are unavailable.",
      confidence_tier: "Low",
      primary_drivers: ["slope"],
      scientific_validation_status: "NOT_VALIDATED",
    },
    {
      hazard_type: "sinkhole",
      susceptibility_score: 0.487,
      credible_interval_80: null,
      credible_interval_95: null,
      uncertainty_intervals_available: false,
      confidence_tier: "Low",
      primary_drivers: [],
      scientific_validation_status: "NOT_VALIDATED",
    },
  ],
  explanation:
    "subsidence: median susceptibility 0.588 (low); primary contributing features: relative_relief.",
  model_version: "ssri-model",
  spatial_output_url: null,
  notes: [
    "requested_by=test-user",
    "Ranking confidence bands are software heuristics only; status remains NOT_VALIDATED.",
  ],
  request_id: "req-live-1",
  checkpoint_sha256: "c".repeat(64),
  checkpoint_dataset_name: "SYNTHETIC-300k-rehearsal",
  checkpoint_dataset_version: "synthetic-300k-1",
  is_fixture_checkpoint: false,
  domain_similarity_calibrated: false,
  channel_schema_version: "v1",
  channel_names: ["elevation", "slope", "ndvi"],
  checkpoint_id: "ssri-model-test",
  location_provenance: {
    submitted_crs: "EPSG:4326",
    submitted: { latitude: 7.09646, longitude: 3.249666, crs: "EPSG:4326" },
    model_grid: { crs: "EPSG:32631", pixel_row: 37, pixel_col: 37 },
  },
  conditioning_features: {
    schema_channel_count: 13,
    layers: {
      overburden_thickness: {
        status: "unavailable",
        value: null,
        unit: "m (thickness; not depth-to-interface)",
        reason:
          "AOI intersects a Total Magnetic Intensity (TMI) catalogue footprint. TMI Z is not overburden thickness and was not substituted. No activated overburden_thickness dataset covers this AOI.",
        used_in_inference: false,
      },
      lineament_density: {
        status: "available",
        value: 0,
        unit: "m_per_m2",
        reason:
          "No lineament length intersects the 500 m × 500 m window centred on the AOI in the working projected CRS. Zero is a measured neighbourhood length, not a substitute for missing data.",
        neighbourhood_window_m: 500,
        source: "geological_catalogue",
        source_geo_id: "geo_test_survey",
        used_in_inference: false,
      },
      lineament_distance: {
        status: "available",
        value: 240,
        unit: "m",
        source: "geological_catalogue",
        source_geo_id: "geo_test_survey",
        used_in_inference: false,
      },
    },
    geological_context: [
      {
        geo_id: "geo_test_survey",
        display_name: "Client survey",
        structural_orientation_theme:
          "Candidate magnetic lineaments trend ≈ NW–SE (circular mean 130°) n=72",
        scientific_validation_status: "NOT_VALIDATED",
      },
    ],
  },
  spatial_output_hazard: "subsidence",
  spatial_output_crs: "EPSG:4326",
};

describe("live assessment result presentation", () => {
  it("uses the preliminary label and one shared score statement", () => {
    const view = buildAssessResultView(SYNTHETIC);
    assert.equal(view.label, PRELIMINARY_ASSESSMENT_LABEL);
    assert.equal(view.label, "Preliminary ground assessment");
    assert.equal(view.sharedScoreStatement, SHARED_SCORE_STATEMENT);
    assert.match(view.sharedScoreStatement, /not probabilities/i);
    assert.match(view.sharedScoreStatement, /not calibrated risk/i);
    assert.match(view.sharedScoreStatement, /No low\/moderate\/high/i);
  });

  it("displays all three scores exactly as the API returned them, without %", () => {
    const view = buildAssessResultView(SYNTHETIC);
    assert.deepEqual(
      view.scores.map((score) => `${score.hazardType}:${score.scoreText}`),
      ["subsidence:58.8", "landslide:52.4", "sinkhole:48.7"],
    );
    assert.deepEqual(
      view.scores.map((score) => score.rawScore),
      [0.588, 0.524, 0.487],
    );
    assert.ok(view.scores.every((score) => !score.scoreText?.includes("%")));
    assert.ok(view.scores.every((score) => score.intervalText == null));
  });

  it("states uncertainty unavailability once, with the reason only in provenance", () => {
    const view = buildAssessResultView(SYNTHETIC);
    assert.equal(view.uncertaintyStatement, UNCERTAINTY_UNAVAILABLE_STATEMENT);
    assert.match(view.uncertaintyTechnicalReason ?? "", /dropout/i);
    const provenance = view.provenance.find(
      (entry) => entry.label === "Uncertainty technical reason",
    );
    assert.match(provenance?.value ?? "", /dropout/i);
  });

  it("keeps technical NOT_VALIDATED in provenance while the label stays client-friendly", () => {
    const view = buildAssessResultView(SYNTHETIC);
    const status = view.provenance.find(
      (entry) => entry.label === "Technical validation status",
    );
    assert.match(status?.value ?? "", /NOT_VALIDATED/);
    assert.doesNotMatch(view.methodologyDisclosure, /NOT_VALIDATED/);
    assert.match(
      view.methodologyDisclosure,
      /Independent scientific validation is pending/,
    );
    assert.match(view.methodologyDisclosure, /synthetic rehearsal corpus/i);
    assert.match(view.methodologyDisclosure, /uncalibrated/i);
    assert.ok(
      view.provenance.some((entry) => entry.label === "Checkpoint SHA-256"),
    );
    assert.ok(view.provenance.some((entry) => entry.label === "Input channels"));
    assert.ok(!view.technicalNotes.some((note) => /confidence bands/i.test(note)));
  });

  it("moves gradient rankings into diagnostics without importance claims", () => {
    const view = buildAssessResultView(SYNTHETIC);
    assert.deepEqual(
      view.diagnostics.map((entry) => entry.hazardType),
      ["subsidence", "landslide"],
    );
    assert.match(view.diagnostics[0].channels, /relative_relief/);
  });

  it("preserves measured zero density, distance, and catalogue provenance", () => {
    const groups = buildConditioningGroups(SYNTHETIC.conditioning_features);
    const lineaments = groups.find((group) => group.id === "lineaments");
    const density = lineaments?.metrics.find(
      (metric) => metric.key === "lineament_density",
    );
    assert.ok(density);
    assert.equal(density.valueText, "0");
    assert.equal(density.status, "available");
    assert.match(density.reason ?? "", /500 m × 500 m window centred on the AOI/);
    assert.equal(
      density.neighbourhood,
      "500 m × 500 m window centred on the AOI",
    );
    assert.match(density.provenance ?? "", /geo_test_survey/);

    const distance = lineaments?.metrics.find(
      (metric) => metric.key === "lineament_distance",
    );
    assert.ok(distance);
    assert.equal(distance.valueText, "240");
    assert.match(distance.provenance ?? "", /Activated geological catalogue/);
    assert.match(distance.usageNote, /geological context only/i);
  });

  it("renders unavailable overburden with its reason and never as zero", () => {
    const groups = buildConditioningGroups(SYNTHETIC.conditioning_features);
    const overburden = groups
      .find((group) => group.id === "overburden")
      ?.metrics.find((metric) => metric.key === "overburden_thickness");
    assert.ok(overburden);
    assert.equal(overburden.valueText, "Unavailable");
    assert.notEqual(overburden.valueText, "0");
    assert.match(overburden.reason ?? "", /not overburden thickness/i);
    assert.match(overburden.reason ?? "", /No activated overburden_thickness/i);
  });

  it("modal source has no duplicated explanation, no % scores, and intact actions", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(
      join(here, "..", "components", "AssessResultModal.tsx"),
      "utf8",
    );
    assert.match(source, /Preliminary ground assessment/);
    assert.doesNotMatch(source, /Research preview · not scientifically validated/);
    assert.doesNotMatch(source, /data-testid="assess-explanation"/);
    assert.doesNotMatch(source, /presentAssessmentExplanation/);
    assert.match(source, /data-testid="assess-model-diagnostics"/);
    assert.match(source, /Methodology and technical provenance/);
    assert.match(source, /data-testid="assess-download-report"/);
    assert.match(source, /data-testid="assess-download-geotiff"/);
    assert.match(source, /data-testid="assess-view-map"/);
    assert.equal(
      (source.match(/Independent scientific validation is pending/g) ?? []).length,
      0,
      "disclosure text must come from the single view helper, not be duplicated in JSX",
    );
    const view = buildAssessResultView(SYNTHETIC);
    assert.equal(
      view.methodologyDisclosure.match(/Independent scientific validation is pending/g)
        ?.length,
      1,
    );
  });
});
