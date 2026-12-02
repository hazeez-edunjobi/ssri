"use client";

import { useEffect, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import {
  downloadAssessmentSpatialOutput,
  type AssessResponse,
  type HazardProfile,
  type ShellSettings,
} from "@/lib/api";
import {
  buildConditioningGroups,
  conditioningSampleCaption,
  geologicalContextLines,
} from "@/lib/conditioning";
import { ASSESSMENT_PREVIEW_LABEL } from "@/lib/activeModelStatus";
import { PresentationDemoProgress } from "@/components/PresentationDemoProgress";
import { downloadAssessmentReportPng } from "@/lib/assessmentReportPng";
import {
  formatGradientChannelSalience,
  formatRelativeSusceptibilityScore,
  formatUncertaintyAvailability,
  presentAssessmentExplanation,
} from "@/lib/assessmentPresentation";
import { presentHazardIntervals } from "@/lib/uncertaintyIntervals";
import { AssessmentExecutionLoader } from "@/components/AssessmentExecutionLoader";
import { Loader } from "@/components/ui/loader";
import type { AssessmentClientPhase } from "@/lib/assessmentExecution";
import type { BackendAssessmentProgress } from "@/lib/assessmentLoading";

/**
 * Deterministic palette (one accent per surface). Indexed by position so it
 * never depends on a hard-coded hazard-name list from the frontend.
 */
const HAZARD_PALETTE = ["#2D6A4F", "#9C6644", "#40916C", "#3EA6FF", "#6B7A71"];

function colorFor(index: number): string {
  return HAZARD_PALETTE[index % HAZARD_PALETTE.length];
}

function gateTone(gate: string | null | undefined): string {
  if (gate === "evaluated") return "text-leaf";
  if (!gate) return "text-stone";
  if (gate === "outside_training_region") return "text-amber-800";
  return "text-stone";
}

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
  if (gate == null) return true; // classic (flag OFF) response
  if (gate === "evaluated") return true;
  return Boolean(profile.preview_unevaluated_scores);
}

function conditioningStatusClass(status: string): string {
  if (status === "available") return "border-leaf/40 bg-leaf/10 text-moss";
  if (status === "nodata") return "border-amber-300 bg-amber-50 text-amber-900";
  return "border-meadow bg-chalk text-stone";
}

type AssessResultModalProps = {
  open: boolean;
  loading: boolean;
  error: string | null;
  result: AssessResponse | null;
  /** Server SSRI_DEMO_MODE — show DEMONSTRATION labeling, not live inference. */
  presentationDemo?: boolean;
  locationLabel: string | null;
  point?: { latitude: number; longitude: number } | null;
  projectedPoint?: {
    crs: string;
    x: number;
    y: number;
    axis_order: string;
  } | null;
  settings?: ShellSettings | null;
  onCancelLoading?: () => void;
  /** Optional backend progress; omit for honest indeterminate processing. */
  loadingProgress?: BackendAssessmentProgress | null;
  /** Client-confirmed assess request phase (live sync POST). */
  executionPhase?: AssessmentClientPhase;
  /** Capture AOI map imagery for the composed PNG when the dashboard map is ready. */
  captureAoiMapImage?: () => Promise<CanvasImageSource | null>;
  onClose: () => void;
  onViewMap: () => void;
};

export function AssessResultModal({
  open,
  loading,
  error,
  result,
  presentationDemo = false,
  locationLabel,
  point,
  projectedPoint,
  settings,
  onCancelLoading,
  loadingProgress = null,
  executionPhase = "awaiting_response",
  captureAoiMapImage,
  onClose,
  onViewMap,
}: AssessResultModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const [geotiffBusy, setGeotiffBusy] = useState(false);
  const [geotiffError, setGeotiffError] = useState<string | null>(null);
  const [pngBusy, setPngBusy] = useState(false);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => {
      setGeotiffBusy(false);
      setGeotiffError(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  // Escape dismisses the dialog and focus returns to whatever was focused
  // before it opened (usually the assessment inputs), so a real user is never
  // trapped behind the overlay even mid-assessment.
  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", handleKey);
    panelRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", handleKey);
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  const downloadReport = () => {
    if (!result || pngBusy) return;
    setPngBusy(true);
    void (async () => {
      let aoiMapImage: CanvasImageSource | null = null;
      try {
        if (captureAoiMapImage) {
          aoiMapImage = await captureAoiMapImage();
        }
      } catch {
        aoiMapImage = null;
      }
      try {
        await downloadAssessmentReportPng({
          result,
          locationLabel,
          point: point ?? null,
          projectedPoint: projectedPoint ?? null,
          settings: settings ?? null,
          presentationDemo,
          aoiMapImage,
        });
      } catch {
        // Keep UI quiet; modal already surfaces assessment errors elsewhere.
      } finally {
        setPngBusy(false);
      }
    })();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="assess-result-title"
      data-testid="assess-result-modal"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-meadow bg-chalk p-5 shadow-soft outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-widest text-leaf">
              Assessment result
            </p>
            <h2
              id="assess-result-title"
              className="mt-1 font-display text-lg text-bark"
            >
              {loading
                ? presentationDemo
                  ? "Preparing assessment report…"
                  : "Running analysis…"
                : error
                  ? "Assessment failed"
                  : result
                    ? `Assessment ${result.assessment_id}`
                    : "Assessment"}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {presentationDemo && (
                <span
                  className="inline-block font-mono text-[10px] uppercase tracking-widest text-leaf"
                  data-testid="assess-illustrative-badge"
                >
                  {ASSESSMENT_PREVIEW_LABEL}
                </span>
              )}
              {!loading && result && (
                <span
                  className="inline-block font-mono text-[10px] uppercase tracking-widest text-stone"
                  data-testid="assess-not-validated"
                >
                  Research preview · not scientifically validated
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-meadow p-1.5 text-stone hover:text-bark"
            aria-label="Close"
            data-testid="assess-result-close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {locationLabel && (
          <p className="mt-3 font-mono text-[11px] text-stone" data-testid="assess-result-location">
            AOI / point: {locationLabel}
          </p>
        )}
        {result?.location_provenance?.submitted && (
          <p
            className="mt-1 font-mono text-[10px] text-stone"
            data-testid="assess-location-provenance"
          >
            API confirmed {result.location_provenance.submitted.latitude.toFixed(6)},{" "}
            {result.location_provenance.submitted.longitude.toFixed(6)} (
            {result.location_provenance.submitted_crs ?? "EPSG:4326"})
            {result.location_provenance.model_grid?.pixel_row != null &&
            result.location_provenance.model_grid?.pixel_col != null
              ? ` · grid r${result.location_provenance.model_grid.pixel_row} c${result.location_provenance.model_grid.pixel_col}`
              : ""}
            {result.location_provenance.model_grid?.crs
              ? ` · ${result.location_provenance.model_grid.crs}`
              : ""}
          </p>
        )}

        {loading && presentationDemo && (
          <PresentationDemoProgress
            active={loading}
            onCancel={onCancelLoading}
          />
        )}
        {loading && !presentationDemo && (
          <AssessmentExecutionLoader
            phase={executionPhase}
            backendProgress={loadingProgress}
            onCancel={onCancelLoading}
            data-testid="assess-result-loading"
          />
        )}

        {!loading && error && (
          <Loader
            variant="section"
            error={error}
            className="mt-4"
            data-testid="assess-result-error"
          />
        )}

        {!loading && result && (
          <div className="mt-4 space-y-3" data-testid="assess-result-body">
            <div
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
              data-testid="assess-limitations-disclosure"
            >
              <p className="font-medium">Methodology and limitations</p>
              <p className="mt-1 leading-relaxed">
                Scores are relative susceptibility rankings inside the model domain —
                not calibrated hazard probabilities. Scientific status: not independently
                validated
                {/synthetic/i.test(String(result.checkpoint_dataset_name || ""))
                  ? "; active checkpoint was trained on a synthetic rehearsal corpus"
                  : ""}
                {!result.domain_similarity_calibrated
                  ? "; domain similarity is uncalibrated"
                  : ""}
                .
                {result.is_fixture_checkpoint
                  ? " This run used a demonstration checkpoint for pipeline checks only."
                  : ""}
              </p>
              <p className="mt-1 font-mono text-[10px] text-amber-900/80">
                {result.checkpoint_id || result.model_version}
                {result.checkpoint_dataset_name
                  ? ` · ${result.checkpoint_dataset_name}@${
                      result.checkpoint_dataset_version ?? "—"
                    }`
                  : ""}
                {result.checkpoint_sha256
                  ? ` · ${result.checkpoint_sha256.slice(0, 12)}…`
                  : ""}
              </p>
            </div>

            {result.hazard_profiles.map((profile, index) => {
              const score = scoreOf(profile);
              const allowed = scoreAllowed(profile);
              const showScore = allowed && score != null;
              return (
                <div
                  key={profile.hazard_type}
                  className="rounded-xl border border-meadow bg-mist px-4 py-3"
                  data-testid={`assess-hazard-${profile.hazard_type}`}
                >
                  <div className="flex items-center justify-between text-sm text-bark">
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: colorFor(index) }}
                      />
                      {profile.hazard_type}
                    </span>
                    <span className="font-mono text-xs" data-testid="assess-hazard-score">
                      {showScore
                        ? `${formatRelativeSusceptibilityScore(score)} (relative ranking)`
                        : "score withheld"}
                    </span>
                  </div>
                  {showScore && score != null && (
                    <div
                      className="mt-2 h-1.5 overflow-hidden rounded-full bg-meadow/50"
                      data-testid="assess-hazard-bar"
                      aria-hidden
                    >
                      <div
                        className="h-full rounded-full transition-[width] duration-500"
                        style={{
                          width: `${Math.max(2, score * 100)}%`,
                          background: colorFor(index),
                        }}
                      />
                    </div>
                  )}
                  {!showScore && profile.reason && (
                    <p className="mt-1 text-xs text-stone" data-testid="assess-hazard-reason">
                      {profile.reason}
                    </p>
                  )}
                  {profile.gate_status && profile.gate_status !== "evaluated" && (
                    <p className={`mt-2 text-xs ${gateTone(profile.gate_status)}`}>
                      Coverage: {profile.gate_status.replaceAll("_", " ")}
                    </p>
                  )}
                  {(() => {
                    const intervals = presentHazardIntervals(profile);
                    if (intervals.kind === "unavailable") return null;
                    return (
                      <p
                        className="mt-1 font-mono text-[11px] text-stone"
                        data-testid="assess-hazard-ci"
                      >
                        80% CI [{intervals.ci80[0].toFixed(3)}, {intervals.ci80[1].toFixed(3)}] ·
                        95% CI [{intervals.ci95[0].toFixed(3)}, {intervals.ci95[1].toFixed(3)}]
                      </p>
                    );
                  })()}
                  {(() => {
                    const salience = formatGradientChannelSalience(profile);
                    if (!salience) return null;
                    return (
                      <div className="mt-1 text-[11px] text-stone" data-testid="assess-hazard-drivers">
                        <p>
                          {salience.label}: {salience.channels}
                        </p>
                        <p className="mt-0.5">{salience.note}</p>
                      </div>
                    );
                  })()}
                </div>
              );
            })}
            {formatUncertaintyAvailability(result.hazard_profiles) && (
              <p
                className="text-[11px] text-stone"
                data-testid="assess-uncertainty-unavailable"
              >
                {formatUncertaintyAvailability(result.hazard_profiles)}
              </p>
            )}

            <div className="space-y-3" data-testid="assess-conditioning">
              <div>
                <p className="text-xs uppercase tracking-widest text-stone">
                  Lineament &amp; overburden analytics
                </p>
                {conditioningSampleCaption(result.conditioning_features) && (
                  <p
                    className="mt-1 font-mono text-[10px] text-stone"
                    data-testid="assess-conditioning-sample"
                  >
                    {conditioningSampleCaption(result.conditioning_features)}
                  </p>
                )}
              </div>
              {geologicalContextLines(result.conditioning_features).length > 0 && (
                <div
                  className="rounded-xl border border-meadow bg-mist px-4 py-3"
                  data-testid="assess-geological-context"
                >
                  <p className="text-sm font-medium text-bark">
                    Geological context
                  </p>
                  <p className="mt-0.5 text-[11px] text-stone">
                    Magnetic interpretation themes from intersecting survey footprints.
                    Not confirmed faults and not hazard scores.
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-bark">
                    {geologicalContextLines(result.conditioning_features).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}
              {buildConditioningGroups(result.conditioning_features).map((group) => (
                <div
                  key={group.id}
                  className="rounded-xl border border-meadow bg-mist px-4 py-3"
                  data-testid={`assess-conditioning-group-${group.id}`}
                >
                  <p className="text-sm font-medium text-bark">{group.title}</p>
                  <p className="mt-0.5 text-[11px] text-stone">{group.subtitle}</p>
                  <ul className="mt-3 space-y-2">
                    {group.metrics.map((metric) => (
                      <li
                        key={metric.key}
                        className="rounded-lg border border-meadow/70 bg-chalk/60 px-3 py-2"
                        data-testid={`assess-conditioning-${metric.key}`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium text-bark">{metric.label}</span>
                          <span
                            className={`rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide ${conditioningStatusClass(metric.status)}`}
                            data-testid={`assess-conditioning-status-${metric.key}`}
                          >
                            {metric.status}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-bark" data-testid={`assess-conditioning-value-${metric.key}`}>
                          {metric.valueText}
                          {metric.status === "available" && metric.unit
                            ? ` · ${metric.unit}`
                            : metric.status !== "available" && metric.unit
                              ? ` · expected unit: ${metric.unit}`
                              : ""}
                        </p>
                        <p className="mt-1 text-[11px] text-stone">{metric.usageNote}</p>
                        {metric.reason ? (
                          <p className="mt-1 text-[11px] text-stone">{metric.reason}</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {result.conditioning_features?.notes?.[0] && (
                <p className="text-[11px] text-stone" data-testid="assess-conditioning-note">
                  {result.conditioning_features.notes[0]}
                </p>
              )}
            </div>

            {presentAssessmentExplanation(result.explanation) ? (
              <p className="text-xs text-stone" data-testid="assess-explanation">
                {presentAssessmentExplanation(result.explanation)}
              </p>
            ) : null}
            {result.notes.length > 0 && (
              <details className="text-[11px] text-stone">
                <summary>Technical notes</summary>
                <ul className="mt-1 list-disc pl-4">
                  {result.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          {!loading && result && (
            <button
              type="button"
              onClick={downloadReport}
              disabled={pngBusy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-meadow px-3 py-2 text-xs text-bark disabled:opacity-60"
              data-testid="assess-download-report"
            >
              <Download className="h-3.5 w-3.5" />
              {pngBusy ? "Preparing PNG…" : "Download PNG report"}
            </button>
          )}
          {!loading &&
            result &&
            (result.spatial_output_hazard || result.spatial_output_url) && (
              <button
                type="button"
                disabled={geotiffBusy}
                data-testid="assess-download-geotiff"
                className="inline-flex items-center gap-1.5 rounded-lg border border-meadow px-3 py-2 text-xs text-bark disabled:opacity-60"
                onClick={() => {
                  if (!result?.assessment_id || geotiffBusy) return;
                  setGeotiffError(null);
                  setGeotiffBusy(true);
                  const hint = result.spatial_output_hazard
                    ? `${result.assessment_id}-${result.spatial_output_hazard}.tif`
                    : `${result.assessment_id}.tif`;
                  void downloadAssessmentSpatialOutput(result.assessment_id, hint)
                    .catch((err: Error) => {
                      setGeotiffError(err.message || "GeoTIFF download failed");
                    })
                    .finally(() => setGeotiffBusy(false));
                }}
              >
                <Download className="h-3.5 w-3.5" />{" "}
                {geotiffBusy
                  ? "Downloading GeoTIFF…"
                  : `Download GeoTIFF${
                      result.spatial_output_hazard
                        ? ` (${result.spatial_output_hazard})`
                        : ""
                    }`}
              </button>
            )}
          {!loading &&
            result &&
            !result.spatial_output_url &&
            !result.spatial_output_hazard && (
              <p
                className="w-full text-[11px] text-stone"
                data-testid="assess-geotiff-absent"
              >
                No spatial GeoTIFF is available for this assessment.
              </p>
            )}
          {geotiffError ? (
            <p
              className="w-full text-[11px] text-amber-900"
              data-testid="assess-geotiff-error"
              role="alert"
            >
              {geotiffError}
            </p>
          ) : null}
          <button
            type="button"
            onClick={onViewMap}
            className="rounded-lg border border-leaf px-3 py-2 text-xs text-moss"
            data-testid="assess-view-map"
          >
            View on map
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-leaf px-3 py-2 text-xs font-medium text-chalk"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
