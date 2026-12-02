/**
 * Assessment presentation honesty — SYNTHETIC fixtures only.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatGradientChannelSalience,
  formatRelativeSusceptibilityScore,
  formatUncertaintyAvailability,
  isUnsupportedRiskClassLabel,
  presentAssessmentExplanation,
} from "./assessmentPresentation.ts";

const SUPPLIED = {
  hazard_type: "subsidence",
  score: 0.588,
  primary_drivers: [
    "relative_relief",
    "ndvi",
    "gravity",
    "magnetics",
    "iron_oxide_index",
  ],
  confidence_tier: "Low",
  uncertainty_intervals_available: false,
  uncertainty_unavailable_reason:
    "Checkpoint has no active stochastic dropout modules; MC credible intervals are unavailable.",
  credible_interval_80: null,
  credible_interval_95: null,
};

test("scores format as relative rankings without inventing classes", () => {
  assert.equal(formatRelativeSusceptibilityScore(0.588), "58.8");
  assert.equal(formatRelativeSusceptibilityScore(0.524), "52.4");
  assert.equal(formatRelativeSusceptibilityScore(0.487), "48.7");
});

test("Low/Moderate/High are treated as unsupported risk-class labels", () => {
  assert.equal(isUnsupportedRiskClassLabel("Low"), true);
  assert.equal(isUnsupportedRiskClassLabel("Moderate"), true);
  assert.equal(isUnsupportedRiskClassLabel("High"), true);
  assert.equal(isUnsupportedRiskClassLabel("Extrapolation Warning"), true);
  assert.equal(isUnsupportedRiskClassLabel(undefined), false);
});

test("gradient channel lists are not labelled as measured attribution", () => {
  const view = formatGradientChannelSalience(SUPPLIED);
  assert.ok(view);
  assert.match(view.label, /gradient magnitude/i);
  assert.match(view.channels, /relative_relief/);
  assert.match(view.note, /not validated feature importance/i);
  assert.doesNotMatch(view.label, /contributing features/i);
});

test("missing uncertainty is reported honestly and zero-width is not accepted", () => {
  const line = formatUncertaintyAvailability([SUPPLIED]);
  assert.ok(line);
  assert.match(line!, /unavailable/i);
  assert.match(line!, /dropout/i);
});

test("legacy explanation claiming attribution and uncertainty is suppressed", () => {
  const legacy =
    "subsidence: median susceptibility 0.588 (low); primary contributing features: relative_relief. " +
    "This explanation is derived from model attribution and uncertainty outputs; it is not a field geological validation.";
  assert.equal(presentAssessmentExplanation(legacy), null);
  assert.ok(
    presentAssessmentExplanation(
      "Relative susceptibility rankings only. Monte Carlo credible intervals are unavailable.",
    ),
  );
});
