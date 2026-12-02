/**
 * Assessment Detail presentation — SYNTHETIC persisted payload only.
 * Pins relative-score wording, no risk classes, no fabricated intervals,
 * honest unavailable evidence, collapsible provenance, and export consistency.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { AssessmentHistoryDetailResponse } from "./api.ts";
import {
  buildAssessmentDetailView,
  buildReportInputFromDetail,
  isMisleadingBandNote,
} from "./assessmentDetailPresentation.ts";
import { buildAssessmentReportBlocks } from "./assessmentReportPng.ts";

const SYNTHETIC_DETAIL: AssessmentHistoryDetailResponse = {
  summary: {
    assessment_id: "assess-detailtest001",
    persisted: true,
    modified_at: "2026-12-01T00:00:00Z",
    model_version: "ssri-model",
    checkpoint_id: "ssri-model-test",
    latitude: 7.09646,
    longitude: 3.249666,
    aoi_source: "point",
    hazards: [
      { hazard_type: "subsidence", point_estimate: 0.588, confidence_tier: "Low" },
      { hazard_type: "landslide", point_estimate: 0.524, confidence_tier: "Low" },
      { hazard_type: "sinkhole", point_estimate: 0.487, confidence_tier: "Low" },
    ],
  },
  assessment: {
    assessment_id: "assess-detailtest001",
    request_id: "req-detail-1",
    model_version: "ssri-model",
    checkpoint_id: "ssri-model-test",
    checkpoint_sha256: "a".repeat(64),
    checkpoint_dataset_name: "SYNTHETIC-300k-rehearsal",
    checkpoint_dataset_version: "synthetic-300k-1",
    is_fixture_checkpoint: false,
    domain_similarity_calibrated: false,
    channel_schema_version: "v1",
    channel_names: ["elevation", "slope", "ndvi"],
    hazard_profiles: [
      {
        hazard_type: "subsidence",
        point_estimate: 0.588,
        susceptibility_score: 0.588,
        credible_interval_80: null,
        credible_interval_95: null,
        uncertainty_intervals_available: false,
        uncertainty_unavailable_reason:
          "Checkpoint has no active stochastic dropout modules; MC credible intervals are unavailable.",
        confidence_tier: "Low",
        primary_drivers: ["relative_relief", "ndvi"],
      },
      {
        hazard_type: "landslide",
        point_estimate: 0.524,
        susceptibility_score: 0.524,
        credible_interval_80: null,
        credible_interval_95: null,
        uncertainty_intervals_available: false,
        uncertainty_unavailable_reason:
          "Checkpoint has no active stochastic dropout modules; MC credible intervals are unavailable.",
        confidence_tier: "Low",
        primary_drivers: ["slope"],
      },
      {
        hazard_type: "sinkhole",
        point_estimate: 0.487,
        susceptibility_score: 0.487,
        credible_interval_80: null,
        credible_interval_95: null,
        uncertainty_intervals_available: false,
        confidence_tier: "Low",
        primary_drivers: [],
      },
    ],
    location_provenance: {
      aoi_source: "point",
      submitted_crs: "EPSG:4326",
      submitted: { latitude: 7.09646, longitude: 3.249666, crs: "EPSG:4326" },
      model_grid: {
        crs: "EPSG:32631",
        resolution_m: 30,
        width: 74,
        height: 74,
        pixel_row: 37,
        pixel_col: 37,
      },
    },
    notes: [
      "requested_by=test-user",
      "checkpoint_sha256=" + "a".repeat(64),
      "uncertainty_intervals_available=false",
      "Ranking confidence bands are software heuristics only; status remains NOT_VALIDATED.",
      "limitation=Synthetic rehearsal checkpoint; not field validated.",
    ],
    explanation:
      "subsidence: median susceptibility 0.588 (low); primary contributing features: relative_relief. " +
      "This explanation is derived from model attribution and uncertainty outputs.",
    spatial_output_url: null,
    conditioning_features: {
      schema_channel_count: 13,
      layers: {
        overburden_thickness: {
          status: "unavailable",
          value: null,
          unit: "m (thickness; not depth-to-interface)",
          reason: "No independent overburden thickness data for this location.",
          used_in_inference: false,
          source: "geological_catalogue",
        },
        lineament_density: {
          status: "unavailable",
          value: null,
          reason: "No lineament density sample was reported.",
          used_in_inference: false,
          source: "geological_catalogue",
        },
        lineament_distance: {
          status: "available",
          value: 240,
          unit: "m",
          used_in_inference: false,
          source: "geological_catalogue",
        },
      },
      geological_context: [],
    },
  },
  spatial_output_hazard: "subsidence",
  spatial_output_crs: "EPSG:4326",
  spatial_output_georef_quality: "acquisition_grid",
  acquisition_evidence: { available: false, historical_gap: true },
  acquisition_evidence_path: "/api/v1/assess/history/assess-detailtest001/evidence",
};

describe("assessment detail presentation", () => {
  it("presents three relative scores without percent signs or risk classes", () => {
    const view = buildAssessmentDetailView(SYNTHETIC_DETAIL);
    assert.deepEqual(
      view.scores.map((score) => `${score.hazardType}:${score.scoreText}`),
      ["subsidence:58.8", "landslide:52.4", "sinkhole:48.7"],
    );
    const rendered = JSON.stringify(view.scores);
    assert.doesNotMatch(rendered, /%/);
    assert.doesNotMatch(rendered, /confidence_tier/i);
    assert.ok(view.scores[0].salience);
    assert.match(view.scores[0].salience!.note, /not validated feature importance/i);
  });

  it("suppresses legacy explanations that describe susceptibility as low", () => {
    const view = buildAssessmentDetailView(SYNTHETIC_DETAIL);
    assert.equal(view.interpretation, null);
    assert.match(view.screeningNote, /preliminary screening/i);
    assert.match(view.screeningNote, /do not\s+establish actual ground conditions/i);
  });

  it("reports unavailable credible intervals without fabricating values", () => {
    const view = buildAssessmentDetailView(SYNTHETIC_DETAIL);
    assert.equal(view.uncertainty.kind, "unavailable");
    assert.match(view.uncertainty.statement, /unavailable for this assessment/i);
    assert.match(view.uncertainty.statement, /has not been quantified/i);
    assert.deepEqual(view.uncertainty.intervals, []);
    assert.match(view.uncertainty.technicalReason ?? "", /dropout/i);
  });

  it("filters the misleading confidence-band note from technical notes", () => {
    assert.equal(
      isMisleadingBandNote(
        "Ranking confidence bands are software heuristics only; status remains NOT_VALIDATED.",
      ),
      true,
    );
    const view = buildAssessmentDetailView(SYNTHETIC_DETAIL);
    assert.ok(view.technicalNotes.some((note) => note.startsWith("requested_by=")));
    assert.ok(!view.technicalNotes.some((note) => /confidence bands/i.test(note)));
    assert.deepEqual(view.limitations, [
      "Synthetic rehearsal checkpoint; not field validated.",
    ]);
  });

  it("shows unavailable evidence honestly and never as zero", () => {
    const view = buildAssessmentDetailView(SYNTHETIC_DETAIL);
    const overburden = view.evidenceGroups
      .find((group) => group.id === "overburden")
      ?.metrics.find((metric) => metric.key === "overburden_thickness");
    assert.ok(overburden);
    assert.equal(overburden.valueText, "Unavailable");
    assert.notEqual(overburden.valueText, "0");
    assert.match(overburden.reason ?? "", /No independent overburden/i);
    assert.match(overburden.usageNote, /not used as an input|geological context/i);
    const distance = view.evidenceGroups
      .find((group) => group.id === "lineaments")
      ?.metrics.find((metric) => metric.key === "lineament_distance");
    assert.equal(distance?.valueText, "240");
    assert.deepEqual(view.catalogueLines, []);
    assert.match(view.terrainInputs.status, /3-channel|13-channel/);
  });

  it("collects provenance for the collapsible technical section", () => {
    const view = buildAssessmentDetailView(SYNTHETIC_DETAIL);
    const labels = view.provenance.map((entry) => entry.label);
    for (const expected of [
      "Assessment ID",
      "Request ID",
      "Checkpoint ID",
      "Checkpoint SHA-256",
      "Training corpus",
      "Input channels",
      "Model grid CRS",
      "Spatial output CRS",
      "Acquisition evidence",
    ]) {
      assert.ok(labels.includes(expected), `missing provenance: ${expected}`);
    }
    const corpus = view.provenance.find((entry) => entry.label === "Training corpus");
    assert.match(corpus?.value ?? "", /SYNTHETIC-300k-rehearsal/);
  });

  it("builds PNG report input from the same persisted values", () => {
    const input = buildReportInputFromDetail(SYNTHETIC_DETAIL);
    assert.equal(input.result.assessment_id, "assess-detailtest001");
    assert.equal(input.result.checkpoint_sha256, "a".repeat(64));
    assert.deepEqual(
      input.result.hazard_profiles.map((profile) => profile.susceptibility_score),
      [0.588, 0.524, 0.487],
    );
    const blocks = buildAssessmentReportBlocks(input);
    const text = blocks
      .flatMap((block) => {
        if (block.kind === "scoreRow") {
          return block.hazards.map((h) => `${h.name}:${h.scoreText}`);
        }
        if (block.kind === "spacer" || block.kind === "mapSlot") return [];
        return [block.text];
      })
      .join("\n");
    assert.match(text, /assess-detailtest001/);
    assert.match(text, /58\.8 ranking/);
    assert.match(text, /NOT_VALIDATED/);
    assert.doesNotMatch(text, /confidence bands are software heuristics/i);
  });

  it("keeps raw payload and notes out of the main client presentation", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(
      join(here, "..", "app", "assessments", "[id]", "page.tsx"),
      "utf8",
    );
    const detailsIndex = source.indexOf("assessment-technical-provenance");
    const payloadIndex = source.indexOf("Stored payload");
    assert.ok(detailsIndex >= 0, "collapsible provenance section missing");
    assert.ok(payloadIndex > detailsIndex, "raw payload must live inside provenance");
    assert.match(source, /Download PNG report/);
    assert.match(source, /Download GeoTIFF/);
    assert.match(source, /Relative susceptibility scores/);
    assert.doesNotMatch(source, /formatHazardLine/);
  });
});
