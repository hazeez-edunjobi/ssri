/**
 * Client presentation for the persisted Assessment Detail page.
 *
 * Built only from the stored assessment payload returned by
 * GET /api/v1/assess/history/{id}. Does not invent scores, intervals,
 * classifications, or geological measurements, and never surfaces
 * confidence_tier (Low/Moderate/High) as a hazard severity class.
 */

import type {
  AssessResponse,
  AssessmentHistoryDetailResponse,
  HazardProfile,
} from "./api";
import type { AssessmentReportPngInput } from "./assessmentReportPng";
import {
  formatGradientChannelSalience,
  formatRelativeSusceptibilityScore,
  presentAssessmentExplanation,
} from "./assessmentPresentation.ts";
import {
  buildConditioningGroups,
  geologicalContextLines,
  type ConditioningFeatures,
  type ConditioningGroupView,
} from "./conditioning.ts";
import { presentHazardIntervals } from "./uncertaintyIntervals.ts";

export const SCREENING_INTERPRETATION =
  "These model-generated rankings can support preliminary screening and help " +
  "prioritise where further site investigation may be warranted. They do not " +
  "establish actual ground conditions, confirmed faults or fractures, or " +
  "whether a hazard will occur.";

export const SCORE_EXPLANATION =
  "Relative susceptibility score (0–100 display scale). Model-generated " +
  "ranking — not a probability and not a calibrated risk estimate.";

const MISLEADING_BAND_NOTE = /ranking confidence bands are software heuristics/i;

export function isMisleadingBandNote(note: string): boolean {
  return MISLEADING_BAND_NOTE.test(note);
}

/** Notes kept for the collapsible technical provenance section only. */
export function technicalNotesFromPayload(notes: string[]): string[] {
  return notes.filter((note) => note.trim() && !isMisleadingBandNote(note));
}

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is string => typeof item === "string" && item.trim().length > 0,
  );
}

export type DetailScoreView = {
  hazardType: string;
  /** 0–100 display-scale ranking text, without a percent sign. */
  scoreText: string | null;
  rawScore: number | null;
  salience: { label: string; channels: string; note: string } | null;
};

export type DetailUncertaintyView = {
  kind: "available" | "unavailable" | "not-reported";
  /** Concise client statement for the main page. */
  statement: string;
  /** Technical reason, shown only in technical provenance. */
  technicalReason: string | null;
  intervals: Array<{ hazardType: string; ci80: string; ci95: string }>;
};

export type AssessmentDetailView = {
  assessmentId: string;
  scores: DetailScoreView[];
  uncertainty: DetailUncertaintyView;
  evidenceGroups: ConditioningGroupView[];
  catalogueLines: string[];
  terrainInputs: { status: string; channelNames: string[] };
  interpretation: string | null;
  screeningNote: string;
  limitations: string[];
  provenance: Array<{ label: string; value: string }>;
  technicalNotes: string[];
};

function parseProfiles(assessment: UnknownRecord): HazardProfile[] {
  const raw = assessment.hazard_profiles;
  if (!Array.isArray(raw)) return [];
  const profiles: HazardProfile[] = [];
  for (const item of raw) {
    const record = asRecord(item);
    if (!record) continue;
    const hazardType = asString(record.hazard_type);
    if (!hazardType) continue;
    const score =
      asNumber(record.susceptibility_score) ??
      asNumber(record.point_estimate) ??
      asNumber(record.score);
    profiles.push({
      hazard_type: hazardType,
      susceptibility_score: score ?? undefined,
      point_estimate: asNumber(record.point_estimate) ?? undefined,
      credible_interval_80: (record.credible_interval_80 ??
        null) as HazardProfile["credible_interval_80"],
      credible_interval_95: (record.credible_interval_95 ??
        null) as HazardProfile["credible_interval_95"],
      uncertainty_intervals_available:
        typeof record.uncertainty_intervals_available === "boolean"
          ? record.uncertainty_intervals_available
          : undefined,
      uncertainty_unavailable_reason: asString(
        record.uncertainty_unavailable_reason,
      ),
      primary_drivers: asStringArray(record.primary_drivers),
      // confidence_tier is intentionally not carried into client views.
    } as HazardProfile & { point_estimate?: number });
  }
  return profiles;
}

function buildUncertainty(profiles: HazardProfile[]): DetailUncertaintyView {
  if (!profiles.length) {
    return {
      kind: "not-reported",
      statement:
        "Credible intervals were not reported for this assessment. Model uncertainty has not been quantified for these scores.",
      technicalReason: null,
      intervals: [],
    };
  }
  const views = profiles.map((profile) => presentHazardIntervals(profile));
  const firstUnavailable = views.find((view) => view.kind === "unavailable");
  if (firstUnavailable) {
    return {
      kind: "unavailable",
      statement:
        "Credible intervals were unavailable for this assessment. Model uncertainty has not been quantified for these scores.",
      technicalReason:
        firstUnavailable.kind === "unavailable" ? firstUnavailable.reason : null,
      intervals: [],
    };
  }
  return {
    kind: "available",
    statement:
      "Empirical Monte Carlo intervals from the model run are listed below as ranking-scale ranges. They are software metrics, not calibrated probability ranges.",
    technicalReason: null,
    intervals: profiles.map((profile, index) => {
      const view = views[index];
      const format = (range: [number, number]) =>
        `${range[0].toFixed(3)}–${range[1].toFixed(3)}`;
      return {
        hazardType: profile.hazard_type,
        ci80: view.kind === "available" ? format(view.ci80) : "—",
        ci95: view.kind === "available" ? format(view.ci95) : "—",
      };
    }),
  };
}

function noteValue(notes: string[], key: string): string | null {
  const prefix = `${key}=`;
  const found = notes.find((note) => note.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() || null : null;
}

export function buildAssessmentDetailView(
  detail: AssessmentHistoryDetailResponse,
): AssessmentDetailView {
  const assessment = asRecord(detail.assessment) ?? {};
  const summary = detail.summary;
  const profiles = parseProfiles(assessment);
  const notes = asStringArray(assessment.notes);

  const scores: DetailScoreView[] =
    profiles.length > 0
      ? profiles.map((profile) => {
          const rawScore =
            profile.susceptibility_score ??
            (profile as { point_estimate?: number }).point_estimate ??
            null;
          return {
            hazardType: profile.hazard_type,
            scoreText: formatRelativeSusceptibilityScore(rawScore),
            rawScore,
            salience: formatGradientChannelSalience(profile),
          };
        })
      : (summary.hazards ?? []).map((hazard) => ({
          hazardType: hazard.hazard_type || "hazard",
          scoreText: formatRelativeSusceptibilityScore(hazard.point_estimate),
          rawScore: hazard.point_estimate ?? null,
          salience: null,
        }));

  const conditioning = (assessment.conditioning_features ??
    null) as ConditioningFeatures;
  const channelNames = asStringArray(assessment.channel_names);
  const conditioningRecord = asRecord(assessment.conditioning_features);
  const schemaChannelCount = asNumber(conditioningRecord?.schema_channel_count);
  const terrainInputs = {
    status: channelNames.length
      ? `${channelNames.length}-channel model input stack recorded for this assessment.`
      : schemaChannelCount != null
        ? `${schemaChannelCount}-channel model input stack recorded for this assessment.`
        : conditioningRecord
          ? "Conditioning payload recorded; the input channel list was not stored on this record."
          : "Input channel list was not stored on this record.",
    channelNames,
  };

  const location = asRecord(assessment.location_provenance) ?? {};
  const modelGrid = asRecord(location.model_grid);
  const submitted = asRecord(location.submitted);
  const evidenceStatus = asRecord(
    (detail as UnknownRecord).acquisition_evidence,
  );
  const datasetName = asString(assessment.checkpoint_dataset_name);
  const datasetVersion = asString(assessment.checkpoint_dataset_version);

  const provenance: Array<{ label: string; value: string }> = [];
  const add = (label: string, value: string | null | undefined) => {
    if (value != null && String(value).trim()) {
      provenance.push({ label, value: String(value) });
    }
  };
  add("Assessment ID", asString(assessment.assessment_id) ?? summary.assessment_id);
  add("Request ID", asString(assessment.request_id));
  add("Persisted at", summary.modified_at);
  add("Model version", asString(assessment.model_version) ?? summary.model_version);
  add("Checkpoint ID", asString(assessment.checkpoint_id) ?? summary.checkpoint_id);
  add("Checkpoint SHA-256", asString(assessment.checkpoint_sha256));
  add(
    "Training corpus",
    datasetName ? `${datasetName}@${datasetVersion ?? "—"}` : null,
  );
  if (datasetName && /synthetic/i.test(datasetName)) {
    add(
      "Training corpus type",
      "Synthetic checkpoint provenance (dataset name); not independently validated field data",
    );
  }
  if (typeof assessment.is_fixture_checkpoint === "boolean") {
    add(
      "Demonstration fixture checkpoint",
      assessment.is_fixture_checkpoint ? "yes" : "no",
    );
  }
  if (typeof assessment.domain_similarity_calibrated === "boolean") {
    add(
      "Domain similarity calibrated",
      assessment.domain_similarity_calibrated ? "yes" : "no (uncalibrated)",
    );
  }
  add("Channel schema", asString(assessment.channel_schema_version));
  add(
    "Input channels",
    channelNames.length ? channelNames.join(", ") : null,
  );
  add("AOI source", asString(location.aoi_source) ?? summary.aoi_source);
  add(
    "Submitted CRS",
    asString(location.submitted_crs) ?? asString(submitted?.crs),
  );
  add("Spatial output CRS", asString(detail.spatial_output_crs));
  add("CRS (notes)", noteValue(notes, "assess_crs"));
  if (modelGrid) {
    add("Model grid CRS", asString(modelGrid.crs));
    add(
      "Model grid resolution",
      asNumber(modelGrid.resolution_m) != null
        ? `${modelGrid.resolution_m} m`
        : null,
    );
    add(
      "Model grid dimensions",
      asNumber(modelGrid.width) != null && asNumber(modelGrid.height) != null
        ? `${modelGrid.width} × ${modelGrid.height} px`
        : null,
    );
    add(
      "Query pixel",
      asNumber(modelGrid.pixel_row) != null && asNumber(modelGrid.pixel_col) != null
        ? `row ${modelGrid.pixel_row}, col ${modelGrid.pixel_col}`
        : null,
    );
  }
  add("Spatial output hazard", asString(detail.spatial_output_hazard));
  add("Georeferencing quality", asString(detail.spatial_output_georef_quality));
  if (evidenceStatus) {
    add(
      "Acquisition evidence",
      evidenceStatus.available === true
        ? "available"
        : "unavailable (historical gap — values cannot be recovered)",
    );
  }
  add("Acquisition evidence API path", asString(detail.acquisition_evidence_path));

  const limitations = [
    ...notes
      .filter((note) => note.startsWith("limitation="))
      .map((note) => note.slice("limitation=".length).trim())
      .filter(Boolean),
    ...profiles.flatMap((profile) => profile.limitations ?? []),
  ].filter((value, index, all) => all.indexOf(value) === index);

  return {
    assessmentId: summary.assessment_id,
    scores,
    uncertainty: buildUncertainty(profiles),
    evidenceGroups: buildConditioningGroups(conditioning),
    catalogueLines: geologicalContextLines(conditioning),
    terrainInputs,
    interpretation: presentAssessmentExplanation(
      asString(assessment.explanation),
    ),
    screeningNote: SCREENING_INTERPRETATION,
    limitations,
    provenance,
    technicalNotes: technicalNotesFromPayload(notes),
  };
}

/** Build the PNG report input from the same persisted detail payload. */
export function buildReportInputFromDetail(
  detail: AssessmentHistoryDetailResponse,
): AssessmentReportPngInput {
  const assessment = asRecord(detail.assessment) ?? {};
  const profiles = parseProfiles(assessment);
  const summary = detail.summary;
  const point =
    summary.latitude != null && summary.longitude != null
      ? { latitude: summary.latitude, longitude: summary.longitude }
      : null;
  const result: AssessResponse = {
    assessment_id: summary.assessment_id,
    hazard_profiles: profiles.map((profile) => ({
      ...profile,
      susceptibility_score:
        profile.susceptibility_score ??
        (profile as { point_estimate?: number }).point_estimate,
    })),
    explanation: asString(assessment.explanation) ?? "",
    model_version: asString(assessment.model_version) ?? "",
    spatial_output_url: asString(assessment.spatial_output_url),
    notes: asStringArray(assessment.notes),
    request_id: asString(assessment.request_id) ?? "",
    checkpoint_sha256: asString(assessment.checkpoint_sha256) ?? "",
    checkpoint_dataset_name: asString(assessment.checkpoint_dataset_name),
    checkpoint_dataset_version: asString(assessment.checkpoint_dataset_version),
    is_fixture_checkpoint: assessment.is_fixture_checkpoint === true,
    domain_similarity_calibrated:
      assessment.domain_similarity_calibrated === true,
    channel_schema_version: asString(assessment.channel_schema_version),
    channel_names: asStringArray(assessment.channel_names),
    checkpoint_id: asString(assessment.checkpoint_id),
    location_provenance: (assessment.location_provenance ??
      null) as AssessResponse["location_provenance"],
    conditioning_features: (assessment.conditioning_features ??
      null) as AssessResponse["conditioning_features"],
    spatial_output_hazard: asString(detail.spatial_output_hazard),
    spatial_output_crs: asString(detail.spatial_output_crs),
    spatial_output_georef_quality: asString(detail.spatial_output_georef_quality),
  };
  return {
    result,
    locationLabel: point
      ? `AOI ${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)}`
      : null,
    point,
  };
}
