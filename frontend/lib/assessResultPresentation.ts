/**
 * Client presentation for the live dashboard assessment result.
 *
 * One shared score interpretation, no per-card disclaimers, no visible
 * NOT_VALIDATED enum, no risk classifications, and no fabricated intervals.
 * Internal/API status values are never altered — only presentation changes.
 */

import type { AssessResponse, HazardProfile } from "./api";
import {
  formatGradientChannelSalience,
  formatRelativeSusceptibilityScore,
} from "./assessmentPresentation.ts";
import { presentHazardIntervals } from "./uncertaintyIntervals.ts";

export const PRELIMINARY_ASSESSMENT_LABEL = "Preliminary ground assessment";

export const SHARED_SCORE_STATEMENT =
  "Relative susceptibility scores on a 0–100 display scale. These are " +
  "model-generated rankings — not probabilities and not calibrated risk " +
  "estimates. No low/moderate/high classification is assigned.";

export const SCORE_SCALE_EXPLANATION =
  "Higher scores indicate a higher relative susceptibility ranking within " +
  "the model's operating domain. They do not represent the percentage " +
  "likelihood of an event.";

export const UNCERTAINTY_UNAVAILABLE_STATEMENT =
  "Uncertainty intervals are unavailable for this model configuration.";

export type HazardExplanation = {
  /** Plain-language definition of the hazard itself. */
  definition: string;
  /** What the displayed score does — and does not — mean. */
  interpretation: string;
};

/**
 * Static educational copy shown under each hazard score. These explanations
 * describe the hazard in general terms; they never imply that the underlying
 * mechanism has been confirmed at the selected location.
 */
export const HAZARD_EXPLANATIONS: Record<string, HazardExplanation> = {
  subsidence: {
    definition:
      "Subsidence is the gradual sinking or downward movement of the ground surface. It can occur when underground materials compact, lose support, or when cavities or weakened ground contribute to surface settlement.",
    interpretation:
      "The model assigns this location a relative subsidence susceptibility score within its model domain. This score is not the probability that ground sinking will occur.",
  },
  landslide: {
    definition:
      "A landslide is the movement of soil, rock, or other earth materials downslope under gravity. Slope, ground conditions, water infiltration, and geological structure can influence slope stability.",
    interpretation:
      "The model assigns this location a relative landslide susceptibility score. This is an experimental model ranking, not a prediction that a landslide will occur.",
  },
  sinkhole: {
    definition:
      "A sinkhole is a localized depression or collapse of the ground surface, often associated with underground cavities, dissolution of susceptible rock, or loss of support beneath the surface.",
    interpretation:
      "The model assigns this location a relative sinkhole susceptibility score. This is not a measured probability of sinkhole formation or evidence that an underground cavity exists.",
  },
};

export function hazardExplanation(hazardType: string): HazardExplanation | null {
  return HAZARD_EXPLANATIONS[hazardType.trim().toLowerCase()] ?? null;
}

export type LiveScoreView = {
  hazardType: string;
  /** 0–100 display-scale ranking text, without a percent sign. */
  scoreText: string | null;
  rawScore: number | null;
  withheldReason: string | null;
  coverage: string | null;
  /** Empirical intervals as ranking-scale text, only when genuinely available. */
  intervalText: string | null;
  /** Static educational explanation for this hazard, when known. */
  explanation: HazardExplanation | null;
};

export type LiveDiagnosticsView = {
  hazardType: string;
  channels: string;
}[];

export type AssessResultView = {
  label: string;
  scores: LiveScoreView[];
  sharedScoreStatement: string;
  /** How to read the 0–100 relative scale (higher = higher ranking only). */
  scoreScaleExplanation: string;
  uncertaintyStatement: string | null;
  /** Stochastic-dropout technical reason for methodology/provenance only. */
  uncertaintyTechnicalReason: string | null;
  diagnostics: LiveDiagnosticsView;
  /** One concise methodology disclosure (validation pending, synthetic, uncalibrated). */
  methodologyDisclosure: string;
  provenance: Array<{ label: string; value: string }>;
  technicalNotes: string[];
};

function scoreOf(profile: HazardProfile): number | null {
  if (typeof profile.score === "number" && Number.isFinite(profile.score)) {
    return profile.score;
  }
  if (
    typeof profile.susceptibility_score === "number" &&
    Number.isFinite(profile.susceptibility_score)
  ) {
    return profile.susceptibility_score;
  }
  return null;
}

function scoreAllowed(profile: HazardProfile): boolean {
  const gate = profile.gate_status;
  if (gate == null) return true;
  if (gate === "evaluated") return true;
  return Boolean(profile.preview_unevaluated_scores);
}

const MISLEADING_BAND_NOTE = /ranking confidence bands are software heuristics/i;

export function buildAssessResultView(result: AssessResponse): AssessResultView {
  const profiles = result.hazard_profiles ?? [];

  const scores: LiveScoreView[] = profiles.map((profile) => {
    const rawScore = scoreOf(profile);
    const showScore = scoreAllowed(profile) && rawScore != null;
    const intervals = presentHazardIntervals(profile);
    return {
      hazardType: profile.hazard_type,
      scoreText: showScore ? formatRelativeSusceptibilityScore(rawScore) : null,
      rawScore: showScore ? rawScore : null,
      withheldReason: showScore ? null : (profile.reason ?? "score withheld"),
      coverage:
        profile.gate_status && profile.gate_status !== "evaluated"
          ? `Coverage: ${profile.gate_status.replaceAll("_", " ")}`
          : null,
      intervalText:
        intervals.kind === "available"
          ? `80% interval ${intervals.ci80[0].toFixed(3)}–${intervals.ci80[1].toFixed(3)} · 95% interval ${intervals.ci95[0].toFixed(3)}–${intervals.ci95[1].toFixed(3)} (ranking scale, 0–1)`
          : null,
      explanation: hazardExplanation(profile.hazard_type),
    };
  });

  const anyUnavailable = profiles.some(
    (profile) => presentHazardIntervals(profile).kind === "unavailable",
  );
  const technicalReason =
    profiles
      .map((profile) => profile.uncertainty_unavailable_reason)
      .find((reason) => typeof reason === "string" && reason.trim().length > 0) ??
    null;

  const diagnostics = profiles
    .map((profile) => {
      const salience = formatGradientChannelSalience(profile);
      return salience
        ? { hazardType: profile.hazard_type, channels: salience.channels }
        : null;
    })
    .filter((entry): entry is { hazardType: string; channels: string } => entry != null);

  const synthetic = /synthetic/i.test(String(result.checkpoint_dataset_name || ""));
  const methodologyDisclosure =
    "Independent scientific validation is pending. Scores are relative " +
    "susceptibility rankings inside the model domain." +
    (synthetic
      ? " The active checkpoint was trained on a synthetic rehearsal corpus."
      : "") +
    (!result.domain_similarity_calibrated
      ? " Domain similarity is uncalibrated."
      : "") +
    (result.is_fixture_checkpoint
      ? " This run used a demonstration checkpoint for pipeline checks only."
      : "");

  const provenance: Array<{ label: string; value: string }> = [];
  const add = (label: string, value: string | null | undefined) => {
    if (value != null && String(value).trim()) {
      provenance.push({ label, value: String(value) });
    }
  };
  add("Assessment ID", result.assessment_id);
  add("Request ID", result.request_id);
  add("Model", result.model_version);
  add("Checkpoint", result.checkpoint_id || result.model_version);
  add("Checkpoint SHA-256", result.checkpoint_sha256);
  add(
    "Training corpus",
    result.checkpoint_dataset_name
      ? `${result.checkpoint_dataset_name}@${result.checkpoint_dataset_version ?? "—"}`
      : null,
  );
  if (synthetic) {
    add("Corpus type", "Synthetic rehearsal corpus (disclosed from dataset name)");
  }
  add("Channel schema", result.channel_schema_version);
  add(
    "Input channels",
    result.channel_names?.length ? result.channel_names.join(", ") : null,
  );
  add(
    "Spatial output CRS",
    result.spatial_output_crs ??
      result.location_provenance?.model_grid?.crs ??
      result.location_provenance?.submitted_crs,
  );
  add(
    "Acquisition",
    result.location_provenance?.submitted
      ? `Submitted point ${result.location_provenance.submitted.latitude.toFixed(6)}, ${result.location_provenance.submitted.longitude.toFixed(6)} (${result.location_provenance.submitted_crs ?? "EPSG:4326"})`
      : null,
  );
  if (result.location_provenance?.model_grid?.crs) {
    add("Model grid CRS", result.location_provenance.model_grid.crs);
  }
  add(
    "Technical validation status",
    profiles[0]?.scientific_validation_status ?? "NOT_VALIDATED (internal status)",
  );
  if (anyUnavailable && technicalReason) {
    add("Uncertainty technical reason", technicalReason);
  }

  return {
    label: PRELIMINARY_ASSESSMENT_LABEL,
    scores,
    sharedScoreStatement: SHARED_SCORE_STATEMENT,
    scoreScaleExplanation: SCORE_SCALE_EXPLANATION,
    uncertaintyStatement: anyUnavailable ? UNCERTAINTY_UNAVAILABLE_STATEMENT : null,
    uncertaintyTechnicalReason: anyUnavailable ? technicalReason : null,
    diagnostics,
    methodologyDisclosure,
    provenance,
    technicalNotes: (result.notes ?? []).filter(
      (note) => note.trim() && !MISLEADING_BAND_NOTE.test(note),
    ),
  };
}
