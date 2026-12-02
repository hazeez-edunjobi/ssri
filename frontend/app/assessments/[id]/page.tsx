"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { RequireSession } from "@/components/auth/RequireSession";
import { PlatformShell } from "@/components/platform/PlatformShell";
import {
  downloadAssessmentSpatialOutput,
  getAssessmentHistoryDetail,
  type AssessmentHistoryDetailResponse,
} from "@/lib/api";
import {
  dashboardHrefForHistory,
  formatHistoryCoords,
} from "@/lib/assessmentHistory";
import {
  buildAssessmentDetailView,
  buildReportInputFromDetail,
  SCORE_EXPLANATION,
} from "@/lib/assessmentDetailPresentation";
import { downloadAssessmentReportPng } from "@/lib/assessmentReportPng";
import { ContentSkeleton, Loader } from "@/components/ui/loader";

function AssessmentDetailWorkspace() {
  const params = useParams();
  const assessmentId = String(params.id || "");
  const [data, setData] = useState<AssessmentHistoryDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [geotiffBusy, setGeotiffBusy] = useState(false);
  const [geotiffError, setGeotiffError] = useState<string | null>(null);
  const [pngBusy, setPngBusy] = useState(false);
  const [pngError, setPngError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!assessmentId) return;
    setLoading(true);
    setError(null);
    try {
      const body = await getAssessmentHistoryDetail(assessmentId);
      setData(body);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : "Could not load assessment detail");
    } finally {
      setLoading(false);
    }
  }, [assessmentId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const summary = data?.summary;
  const view = data ? buildAssessmentDetailView(data) : null;
  const mapHref = summary ? dashboardHrefForHistory(summary) : null;
  const assessment = data?.assessment || {};
  const spatialUrl =
    typeof assessment.spatial_output_url === "string"
      ? assessment.spatial_output_url
      : null;
  const spatialHazard =
    typeof data?.spatial_output_hazard === "string"
      ? data.spatial_output_hazard
      : typeof assessment.spatial_output_hazard === "string"
        ? assessment.spatial_output_hazard
        : null;
  const canDownloadSpatial = Boolean(
    spatialHazard || spatialUrl || data?.spatial_download_path,
  );

  return (
    <PlatformShell>
      <Link href="/assessments" className="text-sm font-semibold text-moss">
        ← Assessment history
      </Link>
      <h1 className="mt-4 font-display text-2xl" data-testid="assessment-detail-heading">
        {assessmentId || "Assessment"}
      </h1>
      <p className="mt-2 max-w-3xl text-sm text-stone">
        Persisted assessment record. Scores are relative susceptibility
        rankings from the model — not probabilities, not calibrated risk
        estimates, and not independently validated (status: NOT_VALIDATED).
      </p>

      {loading && (
        <Loader
          variant="section"
          title="Loading assessment"
          description="Retrieving the persisted response and spatial references."
          skeleton={<ContentSkeleton rows={3} />}
          data-testid="assessment-detail-loading"
        />
      )}

      {!loading && error && (
        <Loader
          variant="section"
          error={error}
          onRetry={() => void load()}
          className="mt-6"
          data-testid="assessment-detail-error"
        />
      )}

      {!loading && !error && summary && view && data && (
        <div className="mt-6 space-y-4" data-testid="assessment-detail">
          <section className="rounded-2xl border border-meadow bg-chalk p-5 text-sm">
            <div className="text-xs text-stone">{summary.modified_at || "Date unknown"}</div>
            <div className="mt-2">{formatHistoryCoords(summary)}</div>

            <h2 className="mt-5 font-display text-lg">Relative susceptibility scores</h2>
            <p className="mt-1 text-xs text-stone" data-testid="assessment-score-explanation">
              {SCORE_EXPLANATION}
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3" data-testid="assessment-scores">
              {view.scores.map((score) => (
                <div
                  key={score.hazardType}
                  className="rounded-xl border border-meadow bg-white p-4"
                >
                  <div className="text-xs font-semibold uppercase tracking-wide text-moss">
                    {score.hazardType}
                  </div>
                  <div className="mt-2 font-display text-3xl">
                    {score.scoreText ?? "Not reported"}
                  </div>
                  <div className="mt-1 text-[11px] text-stone">
                    Relative susceptibility score — model-generated ranking
                  </div>
                  {score.salience && (
                    <div className="mt-2 text-[11px] text-stone">
                      <p>
                        {score.salience.label}: {score.salience.channels}
                      </p>
                      <p className="mt-0.5">{score.salience.note}</p>
                    </div>
                  )}
                </div>
              ))}
              {view.scores.length === 0 && (
                <p className="text-xs text-stone">No hazard scores stored on this record.</p>
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-3 text-xs">
              {mapHref && (
                <Link href={mapHref} className="font-semibold text-moss">
                  Open on assessment map
                </Link>
              )}
              <button
                type="button"
                className="font-semibold text-moss underline disabled:opacity-60"
                data-testid="assessment-detail-download-png"
                disabled={pngBusy}
                onClick={() => {
                  setPngError(null);
                  setPngBusy(true);
                  void downloadAssessmentReportPng(buildReportInputFromDetail(data))
                    .catch((err: Error) =>
                      setPngError(err.message || "PNG report download failed"),
                    )
                    .finally(() => setPngBusy(false));
                }}
              >
                {pngBusy ? "Preparing PNG report…" : "Download PNG report"}
              </button>
              {canDownloadSpatial && (
                <button
                  type="button"
                  className="font-semibold text-moss underline disabled:opacity-60"
                  data-testid="assessment-detail-download-geotiff"
                  disabled={geotiffBusy}
                  onClick={() => {
                    setGeotiffError(null);
                    setGeotiffBusy(true);
                    void downloadAssessmentSpatialOutput(
                      assessmentId,
                      spatialHazard
                        ? `${assessmentId}-${spatialHazard}.tif`
                        : `${assessmentId}.tif`,
                    )
                      .catch((err: Error) =>
                        setGeotiffError(err.message || "GeoTIFF download failed"),
                      )
                      .finally(() => setGeotiffBusy(false));
                  }}
                >
                  {geotiffBusy ? "Downloading GeoTIFF…" : "Download GeoTIFF"}
                </button>
              )}
              {spatialUrl?.startsWith("http") && (
                <a
                  href={spatialUrl}
                  className="font-semibold text-moss"
                  target="_blank"
                  rel="noreferrer"
                >
                  Signed spatial URL
                </a>
              )}
            </div>
            {pngError ? (
              <p className="mt-2 text-xs text-amber-900" role="alert">
                {pngError}
              </p>
            ) : null}
            {geotiffError ? (
              <p className="mt-2 text-xs text-amber-900" role="alert">
                {geotiffError}
              </p>
            ) : null}
          </section>

          <section className="rounded-2xl border border-meadow bg-chalk p-5 text-sm">
            <h2 className="font-display text-lg">Uncertainty</h2>
            <p className="mt-2 text-xs text-stone" data-testid="assessment-uncertainty">
              {view.uncertainty.statement}
            </p>
            {view.uncertainty.kind === "available" && (
              <ul className="mt-2 space-y-1 text-xs text-stone">
                {view.uncertainty.intervals.map((interval) => (
                  <li key={interval.hazardType}>
                    {interval.hazardType}: 80% interval {interval.ci80} · 95% interval{" "}
                    {interval.ci95} (ranking scale, 0–1)
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-meadow bg-chalk p-5 text-sm">
            <h2 className="font-display text-lg">Evidence coverage</h2>
            <p className="mt-2 text-xs text-stone">
              Model inputs and independent geological context are reported
              separately. Unavailable data were not included in inference and
              are never shown as zero.
            </p>
            <div className="mt-3 rounded-xl border border-meadow bg-white p-4 text-xs">
              <div className="font-semibold text-moss">Terrain / environmental model inputs</div>
              <p className="mt-1 text-stone">{view.terrainInputs.status}</p>
              {view.terrainInputs.channelNames.length > 0 && (
                <p className="mt-1 break-words text-stone">
                  Channels: {view.terrainInputs.channelNames.join(", ")}
                </p>
              )}
            </div>
            {view.evidenceGroups.map((group) => (
              <div
                key={group.id}
                className="mt-3 rounded-xl border border-meadow bg-white p-4 text-xs"
              >
                <div className="font-semibold text-moss">{group.title}</div>
                <p className="mt-0.5 text-stone">{group.subtitle}</p>
                <ul className="mt-2 space-y-2">
                  {group.metrics.map((metric) => (
                    <li key={metric.key}>
                      <span className="font-medium">{metric.label}: </span>
                      <span>
                        {metric.valueText}
                        {metric.status === "available" && metric.unit
                          ? ` ${metric.unit}`
                          : ""}
                      </span>
                      {metric.reason && metric.status !== "available" && (
                        <span className="text-stone"> — {metric.reason}</span>
                      )}
                      <div className="text-stone">{metric.usageNote}</div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="mt-3 rounded-xl border border-meadow bg-white p-4 text-xs">
              <div className="font-semibold text-moss">Geological catalogue coverage</div>
              {view.catalogueLines.length > 0 ? (
                <ul className="mt-1 list-disc space-y-1 pl-5 text-stone">
                  {view.catalogueLines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-stone">
                  No intersecting geological catalogue context was reported for
                  this location. This does not confirm the absence of
                  geological structures.
                </p>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-meadow bg-chalk p-5 text-sm">
            <h2 className="font-display text-lg">Interpretation</h2>
            {view.interpretation && (
              <p className="mt-2 text-xs text-stone">{view.interpretation}</p>
            )}
            <p className="mt-2 text-xs text-stone">{view.screeningNote}</p>
          </section>

          <section className="rounded-2xl border border-meadow bg-chalk p-5 text-sm">
            <h2 className="font-display text-lg">Methodology and limitations</h2>
            <p className="mt-2 text-xs text-stone">
              This assessment uses the Stage 2.5 13-channel model contract.
              The checkpoint is of synthetic provenance where disclosed in
              technical provenance below, domain similarity is uncalibrated
              unless stated otherwise, and the model has not been
              independently scientifically validated (NOT_VALIDATED). Scores
              are relative susceptibility rankings for preliminary screening
              only — not calibrated hazard probabilities, risk estimates, or
              confirmed hazard severity.
            </p>
            {view.limitations.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-stone">
                {view.limitations.map((limitation) => (
                  <li key={limitation}>{limitation}</li>
                ))}
              </ul>
            )}
          </section>

          <details
            className="rounded-2xl border border-meadow bg-chalk p-5 text-sm"
            data-testid="assessment-technical-provenance"
          >
            <summary className="cursor-pointer font-display text-lg">
              Technical provenance
            </summary>
            <dl className="mt-3 space-y-1 text-xs">
              {view.provenance.map((entry) => (
                <div key={entry.label} className="flex flex-wrap gap-2">
                  <dt className="font-semibold text-moss">{entry.label}:</dt>
                  <dd className="break-all text-stone">{entry.value}</dd>
                </div>
              ))}
            </dl>
            {view.uncertainty.technicalReason && (
              <p className="mt-3 text-xs text-stone">
                Credible intervals unavailable — technical reason:{" "}
                {view.uncertainty.technicalReason}
              </p>
            )}
            {view.technicalNotes.length > 0 && (
              <>
                <h3 className="mt-4 text-xs font-semibold text-moss">Processing notes</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-stone">
                  {view.technicalNotes.map((note) => (
                    <li key={note.slice(0, 80)}>{note}</li>
                  ))}
                </ul>
              </>
            )}
            <h3 className="mt-4 text-xs font-semibold text-moss">Stored payload</h3>
            <pre className="mt-2 max-h-96 overflow-auto rounded-lg bg-mist p-3 text-xs">
              {JSON.stringify(assessment, null, 2)}
            </pre>
          </details>
        </div>
      )}
    </PlatformShell>
  );
}

export default function AssessmentDetailPage() {
  return (
    <RequireSession nextPath="/assessments">
      <AssessmentDetailWorkspace />
    </RequireSession>
  );
}
