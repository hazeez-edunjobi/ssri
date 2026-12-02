/**
 * Honest client presentation for assessment scores / channel lists.
 * Does not invent classification thresholds, attribution, or uncertainty.
 */

import type { HazardProfile } from "./api";
import { presentHazardIntervals } from "./uncertaintyIntervals.ts";

/** Score as relative ranking text (0–1 model output × 100 for display). */
export function formatRelativeSusceptibilityScore(
  score: number | null | undefined,
): string | null {
  if (score == null || !Number.isFinite(score)) return null;
  return `${(score * 100).toFixed(1)}`;
}

/**
 * Gradient-magnitude channel names from the API — heuristic salience only.
 * Returns null when the payload has no driver list.
 */
export function formatGradientChannelSalience(
  profile: Pick<HazardProfile, "primary_drivers">,
): { label: string; channels: string; note: string } | null {
  const drivers = (profile.primary_drivers ?? []).filter(
    (name) => typeof name === "string" && name.trim().length > 0,
  );
  if (!drivers.length) return null;
  return {
    label: "Channels by input-gradient magnitude",
    channels: drivers.join(", "),
    note: "Heuristic software ranking of input channels — not validated feature importance or causal attribution.",
  };
}

/** True when the profile claims Low/Moderate/High-style tiers (must not be shown as hazard severity). */
export function isUnsupportedRiskClassLabel(tier: string | null | undefined): boolean {
  if (!tier) return false;
  const normalized = tier.trim().toLowerCase();
  return (
    normalized === "low" ||
    normalized === "moderate" ||
    normalized === "high" ||
    normalized.includes("extrapolation")
  );
}

/** One-line uncertainty honesty for the client surface. */
export function formatUncertaintyAvailability(
  profiles: Array<Pick<HazardProfile, "uncertainty_intervals_available" | "uncertainty_unavailable_reason" | "credible_interval_80" | "credible_interval_95">>,
): string | null {
  if (!profiles.length) return null;
  const anyUnavailable = profiles.some((p) => {
    const view = presentHazardIntervals(p);
    return view.kind === "unavailable";
  });
  if (!anyUnavailable) return null;
  const reason = profiles
    .map((p) => p.uncertainty_unavailable_reason)
    .find((r) => typeof r === "string" && r.trim().length > 0);
  return reason
    ? `Monte Carlo credible intervals unavailable: ${reason}`
    : "Monte Carlo credible intervals are unavailable for this checkpoint.";
}

/**
 * Hide legacy explanations that implied calibrated risk classes or available
 * uncertainty when those claims are not supported.
 */
export function presentAssessmentExplanation(
  text: string | null | undefined,
): string | null {
  if (!text || !text.trim()) return null;
  if (/attribution and uncertainty outputs/i.test(text)) return null;
  if (
    /\((low|moderate|high)\)/i.test(text) &&
    /primary contributing features/i.test(text)
  ) {
    return null;
  }
  return text.trim();
}
