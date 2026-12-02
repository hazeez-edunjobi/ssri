"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Info, X } from "lucide-react";
import {
  downloadAssessmentSpatialOutput,
  type AssessResponse,
  type ShellSettings,
} from "@/lib/api";
import {
  buildConditioningGroups,
  conditioningSampleCaption,
  geologicalContextExplanations,
  geologicalContextLines,
  geologicalOrientationStats,
} from "@/lib/conditioning";
import { ASSESSMENT_PREVIEW_LABEL } from "@/lib/activeModelStatus";
import { PresentationDemoProgress } from "@/components/PresentationDemoProgress";
import { downloadAssessmentReportPng } from "@/lib/assessmentReportPng";
import { buildAssessResultView } from "@/lib/assessResultPresentation";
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

  const resultView = result ? buildAssessResultView(result) : null;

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
                  data-testid="assess-preliminary-label"
                >
                  Preliminary ground assessment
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

        {!loading && result && resultView && (
          <div className="mt-4 space-y-3" data-testid="assess-result-body">
            <div>
              <p className="text-xs uppercase tracking-widest text-stone">
                Model outputs
              </p>
              <p
                className="mt-1 text-[11px] leading-relaxed text-stone"
                data-testid="assess-score-statement"
              >
                {resultView.sharedScoreStatement}
              </p>
              <p
                className="mt-1 text-[11px] leading-relaxed text-stone"
                data-testid="assess-score-scale-explanation"
              >
                {resultView.scoreScaleExplanation}
              </p>
            </div>

            {resultView.scores.map((score, index) => (
              <div
                key={score.hazardType}
                className="rounded-xl border border-meadow bg-mist px-4 py-3"
                data-testid={`assess-hazard-${score.hazardType}`}
              >
                <div className="flex items-center justify-between text-sm text-bark">
                  <span className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: colorFor(index) }}
                    />
                    {score.hazardType}
                  </span>
                  <span className="font-mono text-xs" data-testid="assess-hazard-score">
                    {score.scoreText ?? "score withheld"}
                  </span>
                </div>
                {score.rawScore != null && (
                  <div
                    className="mt-2 h-1.5 overflow-hidden rounded-full bg-meadow/50"
                    data-testid="assess-hazard-bar"
                    aria-hidden
                  >
                    <div
                      className="h-full rounded-full transition-[width] duration-500"
                      style={{
                        width: `${Math.max(2, score.rawScore * 100)}%`,
                        background: colorFor(index),
                      }}
                    />
                  </div>
                )}
                {score.scoreText == null && score.withheldReason && (
                  <p className="mt-1 text-xs text-stone" data-testid="assess-hazard-reason">
                    {score.withheldReason}
                  </p>
                )}
                {score.coverage && (
                  <p
                    className={`mt-2 text-xs ${
                      score.coverage.includes("outside training region")
                        ? "text-amber-800"
                        : "text-stone"
                    }`}
                  >
                    {score.coverage}
                  </p>
                )}
                {score.intervalText && (
                  <p
                    className="mt-1 font-mono text-[11px] text-stone"
                    data-testid="assess-hazard-ci"
                  >
                    {score.intervalText}
                  </p>
                )}
                {score.explanation && (
                  <details
                    className="mt-2 border-t border-meadow/60 pt-2"
                    data-testid={`assess-hazard-explanation-${score.hazardType}`}
                  >
                    <summary className="flex cursor-pointer items-center gap-1 text-[11px] font-medium text-bark">
                      <Info className="h-3 w-3 text-stone" aria-hidden />
                      What this means
                    </summary>
                    <p className="mt-1 text-[11px] leading-relaxed text-stone">
                      {score.explanation.definition}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-stone">
                      {score.explanation.interpretation}
                    </p>
                  </details>
                )}
              </div>
            ))}
            {resultView.uncertaintyStatement && (
              <p
                className="text-[11px] text-stone"
                data-testid="assess-uncertainty-unavailable"
              >
                {resultView.uncertaintyStatement}
              </p>
            )}

            <div className="space-y-3" data-testid="assess-conditioning">
              <div>
                <p className="text-xs uppercase tracking-widest text-stone">
                  Geological evidence
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-stone">
                  Independent geological analytics, shown separately from the
                  model outputs above. Candidate structures are not confirmed
                  faults.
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
                  {geologicalOrientationStats(result.conditioning_features).map(
                    (stats) => (
                      <div
                        key={stats.datasetName}
                        className="mt-3 border-t border-meadow/60 pt-2"
                        data-testid="assess-orientation-stats"
                      >
                        <p className="text-[10px] font-medium uppercase tracking-wide text-stone">
                          Orientation statistics — separate measures
                        </p>
                        <ul className="mt-1 space-y-0.5 text-[11px] leading-relaxed text-stone">
                          {stats.circularMeanDeg != null && (
                            <li data-testid="assess-circular-mean">
                              Circular mean orientation: approximately{" "}
                              {stats.circularMeanDeg}° (average direction of the
                              candidate lineaments, undirected 0–180°)
                            </li>
                          )}
                          {stats.dominantRoseBinDeg != null && (
                            <li data-testid="assess-dominant-rose-bin">
                              Dominant rose bin: {stats.dominantRoseBinDeg[0]}–
                              {stats.dominantRoseBinDeg[1]}° (most frequent 15°
                              orientation sector — a different statistic from
                              the circular mean)
                            </li>
                          )}
                          {stats.totalLineaments != null && (
                            <li data-testid="assess-lineament-total">
                              Candidate lineaments in survey:{" "}
                              {stats.totalLineaments} (candidate magnetic
                              lineaments, not confirmed faults)
                            </li>
                          )}
                        </ul>
                      </div>
                    ),
                  )}
                  {geologicalContextExplanations(
                    geologicalContextLines(result.conditioning_features),
                  ).length > 0 && (
                    <div
                      className="mt-3 border-t border-meadow/60 pt-2"
                      data-testid="assess-geological-context-explanations"
                    >
                      <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-stone">
                        <Info className="h-3 w-3" aria-hidden />
                        What this means
                      </p>
                      <dl className="mt-1 space-y-1 text-[11px] leading-relaxed text-stone">
                        {geologicalContextExplanations(
                          geologicalContextLines(result.conditioning_features),
                        ).map((entry) => (
                          <div key={entry.term}>
                            <dt className="inline font-semibold text-bark">
                              {entry.term}:{" "}
                            </dt>
                            <dd className="inline">{entry.explanation}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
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
                          {metric.primaryValueText ?? metric.valueText}
                          {metric.primaryValueText
                            ? ""
                            : metric.status === "available" && metric.unit
                              ? ` · ${metric.unit}`
                              : metric.status !== "available" && metric.unit
                                ? ` · expected unit: ${metric.unit}`
                                : ""}
                        </p>
                        {metric.exactValueText ? (
                          <p
                            className="mt-0.5 font-mono text-[10px] text-stone"
                            data-testid={`assess-conditioning-exact-${metric.key}`}
                          >
                            Exact measurement: {metric.exactValueText}
                          </p>
                        ) : null}
                        <p className="mt-1 text-[11px] text-stone">{metric.usageNote}</p>
                        {metric.whatThisMeans ? (
                          <div
                            className="mt-2 border-t border-meadow/60 pt-2"
                            data-testid={`assess-what-this-means-${metric.key}`}
                          >
                            <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-stone">
                              <Info className="h-3 w-3" aria-hidden />
                              What this means
                            </p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-stone">
                              {metric.whatThisMeans}
                            </p>
                          </div>
                        ) : null}
                        {metric.neighbourhood ? (
                          <p className="mt-1 text-[11px] text-stone">
                            Neighbourhood: {metric.neighbourhood} in the working
                            projected CRS.
                          </p>
                        ) : null}
                        {metric.provenance ? (
                          <p className="mt-1 text-[11px] text-stone">
                            Source: {metric.provenance}
                          </p>
                        ) : null}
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

            {resultView.diagnostics.length > 0 && (
              <details
                className="text-[11px] text-stone"
                data-testid="assess-model-diagnostics"
              >
                <summary className="cursor-pointer text-xs font-medium text-bark">
                  Model diagnostics
                </summary>
                <p className="mt-1 leading-relaxed">
                  Input-gradient channel rankings are heuristic channel
                  salience only — not validated feature importance or causal
                  attribution.
                </p>
                <ul className="mt-1 list-disc space-y-1 pl-4">
                  {resultView.diagnostics.map((entry) => (
                    <li key={entry.hazardType}>
                      {entry.hazardType}: {entry.channels}
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <details
              className="text-[11px] text-stone"
              data-testid="assess-limitations-disclosure"
            >
              <summary className="cursor-pointer text-xs font-medium text-bark">
                Methodology and technical provenance
              </summary>
              <p className="mt-1 leading-relaxed">
                {resultView.methodologyDisclosure}
              </p>
              {resultView.uncertaintyTechnicalReason && (
                <p className="mt-1 leading-relaxed">
                  Uncertainty intervals unavailable — technical reason:{" "}
                  {resultView.uncertaintyTechnicalReason}
                </p>
              )}
              <dl className="mt-2 space-y-1">
                {resultView.provenance.map((entry) => (
                  <div key={entry.label} className="flex flex-wrap gap-1">
                    <dt className="font-semibold">{entry.label}:</dt>
                    <dd className="break-all">{entry.value}</dd>
                  </div>
                ))}
              </dl>
              {resultView.technicalNotes.length > 0 && (
                <>
                  <p className="mt-2 font-semibold">Technical notes</p>
                  <ul className="mt-1 list-disc pl-4">
                    {resultView.technicalNotes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </>
              )}
            </details>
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
