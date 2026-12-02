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
  HAZARD_EXPLANATIONS,
  hazardExplanation,
  PRELIMINARY_ASSESSMENT_LABEL,
  SCORE_SCALE_EXPLANATION,
  SHARED_SCORE_STATEMENT,
  UNCERTAINTY_UNAVAILABLE_STATEMENT,
} from "./assessResultPresentation.ts";
import {
  buildConditioningGroups,
  geologicalContextExplanations,
  geologicalContextLines,
  geologicalOrientationStats,
} from "./conditioning.ts";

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

  it("attaches the correct hazard explanation under each score, unchanged", () => {
    const view = buildAssessResultView(SYNTHETIC);
    assert.deepEqual(
      view.scores.map((score) => score.hazardType),
      ["subsidence", "landslide", "sinkhole"],
    );
    // Scores themselves are untouched by the explanations.
    assert.deepEqual(
      view.scores.map((score) => score.scoreText),
      ["58.8", "52.4", "48.7"],
    );
    const [subsidence, landslide, sinkhole] = view.scores;
    assert.match(subsidence.explanation?.definition ?? "", /gradual sinking/i);
    assert.match(
      subsidence.explanation?.interpretation ?? "",
      /relative subsidence susceptibility score/i,
    );
    assert.match(landslide.explanation?.definition ?? "", /downslope/i);
    assert.match(
      landslide.explanation?.interpretation ?? "",
      /relative landslide susceptibility score/i,
    );
    assert.match(sinkhole.explanation?.definition ?? "", /localized depression/i);
    assert.match(
      sinkhole.explanation?.interpretation ?? "",
      /relative sinkhole susceptibility score/i,
    );
    // Each explanation is bound to its own hazard, not a shared generic text.
    assert.equal(subsidence.explanation, HAZARD_EXPLANATIONS.subsidence);
    assert.equal(landslide.explanation, HAZARD_EXPLANATIONS.landslide);
    assert.equal(sinkhole.explanation, HAZARD_EXPLANATIONS.sinkhole);
    assert.equal(hazardExplanation("unknown_hazard"), null);
  });

  it("explanations explicitly distinguish rankings from probabilities", () => {
    const view = buildAssessResultView(SYNTHETIC);
    assert.match(
      view.scores[0].explanation?.interpretation ?? "",
      /not the probability that ground sinking will occur/i,
    );
    assert.match(
      view.scores[1].explanation?.interpretation ?? "",
      /experimental model ranking, not a prediction/i,
    );
    assert.match(
      view.scores[2].explanation?.interpretation ?? "",
      /not a measured probability of sinkhole formation/i,
    );
    assert.match(
      view.scores[2].explanation?.interpretation ?? "",
      /not .* evidence that an underground cavity exists/i,
    );
    for (const score of view.scores) {
      assert.doesNotMatch(
        `${score.explanation?.definition} ${score.explanation?.interpretation}`,
        /low risk|moderate risk|high risk|% probability/i,
      );
      assert.ok(!score.scoreText?.includes("%"));
    }
  });

  it("modal renders explanations, context terms, and intact provenance/actions", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(
      join(here, "..", "components", "AssessResultModal.tsx"),
      "utf8",
    );
    // Hazard explanations are expandable and placed inside each hazard card.
    assert.match(source, /assess-hazard-explanation-\$\{score\.hazardType\}/);
    assert.match(source, /score\.explanation\.definition/);
    assert.match(source, /score\.explanation\.interpretation/);
    // "What this means" blocks for geological indicators and context terms.
    assert.match(source, /assess-what-this-means-\$\{metric\.key\}/);
    assert.match(source, /metric\.whatThisMeans/);
    assert.match(source, /assess-geological-context-explanations/);
    assert.match(source, /geologicalContextExplanations\(/);
    assert.match(source, /What this means/);
    // Technical provenance and downloads remain present and unchanged.
    assert.match(source, /Methodology and technical provenance/);
    assert.match(source, /resultView\.provenance\.map/);
    assert.match(source, /data-testid="assess-download-report"/);
    assert.match(source, /data-testid="assess-download-geotiff"/);
    assert.match(source, /data-testid="assess-view-map"/);
    assert.match(source, /downloadAssessmentReportPng/);
    assert.match(source, /downloadAssessmentSpatialOutput/);
  });

  it("geological context explanations render without changing the data", () => {
    const lines = geologicalContextLines(SYNTHETIC.conditioning_features);
    const before = [...lines];
    const explanations = geologicalContextExplanations(lines);
    assert.deepEqual(lines, before);
    const terms = explanations.map((entry) => entry.term);
    assert.ok(terms.includes("Candidate magnetic lineaments"));
    assert.ok(terms.includes("Circular mean orientation"));
    const candidate = explanations.find(
      (entry) => entry.term === "Candidate magnetic lineaments",
    );
    assert.match(
      candidate?.explanation ?? "",
      /require geological or field verification before being identified as faults or fractures/i,
    );
    assert.doesNotMatch(candidate?.explanation ?? "", /confirmed fault(?!s or fractures)/i);
    const circular = explanations.find(
      (entry) => entry.term === "Circular mean orientation",
    );
    assert.match(circular?.explanation ?? "", /circular statistics/i);
    assert.match(circular?.explanation ?? "", /not proof of a regional fault direction/i);
    // Terms absent from the lines are not explained.
    assert.ok(!terms.includes("Low magnetic zones"));
    const zoneExplanations = geologicalContextExplanations([
      "Survey: Low magnetic zones associated with sedimentary formations",
      "Survey: High magnetic zones associated with basement complex",
    ]);
    assert.deepEqual(
      zoneExplanations.map((entry) => entry.term),
      ["Low magnetic zones", "High magnetic zones"],
    );
    assert.match(
      zoneExplanations[0].explanation,
      /cannot conclusively identify a rock formation/i,
    );
    assert.match(zoneExplanations[1].explanation, /not a definitive rock classification/i);
  });

  it("explains the relative score scale without probability claims", () => {
    const view = buildAssessResultView(SYNTHETIC);
    assert.equal(view.scoreScaleExplanation, SCORE_SCALE_EXPLANATION);
    assert.match(
      view.scoreScaleExplanation,
      /Higher scores indicate a higher relative susceptibility ranking/i,
    );
    assert.match(
      view.scoreScaleExplanation,
      /do not represent the percentage likelihood of an event/i,
    );
    // No percent sign, no severity classes, no positive probability claim.
    assert.ok(!view.scoreScaleExplanation.includes("%"));
    assert.doesNotMatch(
      view.scoreScaleExplanation,
      /\b(low|moderate|high) (hazard|risk|severity)\b/i,
    );
    assert.doesNotMatch(
      view.scoreScaleExplanation,
      /is the probability|will occur|will happen/i,
    );
    // Existing disclaimer is unchanged.
    assert.equal(view.sharedScoreStatement, SHARED_SCORE_STATEMENT);
  });

  it("formats distance in kilometres while preserving the exact measurement", () => {
    const groups = buildConditioningGroups({
      layers: {
        overburden_thickness: { status: "unavailable", value: null },
        lineament_density: { status: "available", value: 0, unit: "m_per_m2" },
        lineament_distance: {
          status: "available",
          value: 6337.176,
          unit: "m",
          source: "geological_catalogue",
          used_in_inference: false,
        },
      },
    });
    const distance = groups
      .find((group) => group.id === "lineaments")
      ?.metrics.find((metric) => metric.key === "lineament_distance");
    assert.ok(distance);
    assert.equal(distance.primaryValueText, "approximately 6.34 km");
    assert.equal(distance.exactValueText, "6,337.176 m");
    assert.equal(distance.valueText, "6337.176");
    assert.match(distance.whatThisMeans ?? "", /not confirmed faults/i);
    assert.match(distance.usageNote ?? "", /geological context only/i);
  });

  it("keeps circular mean and dominant rose bin as distinct statistics", () => {
    const stats = geologicalOrientationStats({
      geological_context: [
        {
          display_name: "Abeokuta TMI Sheet 260",
          structural_orientation_theme:
            "Candidate magnetic lineaments trend ≈ E–W (circular mean 81°) dominant rose bin 90–105° n=72",
        },
      ],
    });
    assert.equal(stats.length, 1);
    assert.equal(stats[0].circularMeanDeg, 81);
    assert.deepEqual(stats[0].dominantRoseBinDeg, [90, 105]);
    assert.equal(stats[0].totalLineaments, 72);
    // Distinct measures: the mean is not inside the dominant bin here.
    assert.ok(
      stats[0].circularMeanDeg < stats[0].dominantRoseBinDeg[0] ||
        stats[0].circularMeanDeg > stats[0].dominantRoseBinDeg[1],
    );
    const here = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(
      join(here, "..", "components", "AssessResultModal.tsx"),
      "utf8",
    );
    assert.match(source, /data-testid="assess-circular-mean"/);
    assert.match(source, /data-testid="assess-dominant-rose-bin"/);
    assert.match(source, /data-testid="assess-orientation-stats"/);
    assert.match(source, /assess-score-scale-explanation/);
    assert.match(source, /assess-conditioning-exact-\$\{metric\.key\}/);
    assert.match(source, /metric\.primaryValueText/);
  });

  it("homepage no longer describes scores as event chances", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const homepage = readFileSync(
      join(here, "..", "components", "landing", "CorePlatform.tsx"),
      "utf8",
    );
    assert.match(
      homepage,
      /SSRI presents relative susceptibility rankings for landslide, sinkhole, and ground settling/i,
    );
    assert.match(homepage, /explanations of model limitations/i);
    assert.doesNotMatch(homepage, /higher or lower chance/i);
    assert.doesNotMatch(homepage, /chance of landslide/i);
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
    assert.match(density.whatThisMeans ?? "", /measured local result/i);
    assert.match(density.whatThisMeans ?? "", /defined local search window/i);

    const distance = lineaments?.metrics.find(
      (metric) => metric.key === "lineament_distance",
    );
    assert.ok(distance);
    assert.equal(distance.valueText, "240");
    assert.equal(distance.unit, "m");
    assert.match(
      distance.whatThisMeans ?? "",
      /not confirmed faults or fractures/i,
    );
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
    assert.match(
      overburden.whatThisMeans ?? "",
      /No independent overburden-thickness dataset currently covers this location/i,
    );
    assert.match(
      overburden.whatThisMeans ?? "",
      /cannot be substituted for overburden thickness/i,
    );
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
