"use client";

import { useMemo, useState } from "react";
import type { GeologicalDataset, MagneticProducts } from "@/lib/geologicalApi";
import {
  runGeologicalDepthAnalysis,
  runGeologicalDepthSurface,
  runGeologicalResearchWorkflow,
} from "@/lib/geologicalApi";
import { measurementFamily } from "@/lib/geologicalPresentation";
import {
  buildRosePetals,
  describeOrientationFromAzimuths,
  roseBinsFromAzimuths,
} from "@/lib/lineamentRose";
import type { LineamentFeature } from "@/lib/geologicalPresentation";

type Props = {
  geoId: string;
  dataset: GeologicalDataset;
  magnetic: MagneticProducts | null;
  lineamentFeatures: LineamentFeature[];
  busy: boolean;
  onBusy: (value: boolean) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onRefresh: () => Promise<void>;
  inclinationDeg?: string;
  declinationDeg?: string;
  gridResolution?: string;
};

function num(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return value.toFixed(1);
  return "—";
}

export function GeophysicalResearchAnalysis({
  geoId,
  dataset,
  magnetic,
  lineamentFeatures,
  busy,
  onBusy,
  onNotice,
  onError,
  onRefresh,
  inclinationDeg = "",
  declinationDeg = "",
  gridResolution = "100",
}: Props) {
  const [structuralIndex, setStructuralIndex] = useState("1.0");
  const [eulerWindow, setEulerWindow] = useState("7");
  const [maxDepth, setMaxDepth] = useState("");
  const family = measurementFamily(dataset.measurement_type);
  const isTmi = family === "tmi";
  const isDepthObs = family === "depth" || family === "overburden";

  const depthEntry = magnetic?.depth_to_magnetic_sources || null;
  const comparisonRows = useMemo(() => {
    const comparison = depthEntry?.comparison as
      | { rows?: Array<Record<string, unknown>> }
      | undefined;
    return Array.isArray(comparison?.rows) ? comparison!.rows! : [];
  }, [depthEntry]);

  const orientationTheme = useMemo(() => {
    const az = lineamentFeatures
      .map((f) => f.azimuthDeg)
      .filter((v): v is number => typeof v === "number");
    return describeOrientationFromAzimuths(az);
  }, [lineamentFeatures]);

  const rose = useMemo(() => {
    const az = lineamentFeatures
      .map((f) => f.azimuthDeg)
      .filter((v): v is number => typeof v === "number");
    const bins = roseBinsFromAzimuths(az, 15);
    return buildRosePetals(bins, { radius: 70, cx: 100, cy: 100 });
  }, [lineamentFeatures]);

  const runDepth = async () => {
    onBusy(true);
    onError("");
    try {
      const si = Number(structuralIndex);
      const win = Number(eulerWindow);
      const maxD = maxDepth.trim() ? Number(maxDepth) : undefined;
      await runGeologicalDepthAnalysis(geoId, {
        structural_index: Number.isFinite(si) ? si : 1,
        euler_window: Number.isFinite(win) ? Math.round(win) : 7,
        max_depth_m: maxD && Number.isFinite(maxD) ? maxD : undefined,
      });
      await onRefresh();
      onNotice(
        `Depth-to-magnetic-source analysis completed for ${geoId} (NOT_VALIDATED). Methods compared side-by-side — not combined into basement.`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Depth analysis failed");
    } finally {
      onBusy(false);
    }
  };

  const runFullWorkflow = async () => {
    onBusy(true);
    onError("");
    try {
      const res = Number(gridResolution);
      const inc = inclinationDeg.trim() ? Number(inclinationDeg) : undefined;
      const dec = declinationDeg.trim() ? Number(declinationDeg) : undefined;
      const body = await runGeologicalResearchWorkflow(geoId, {
        resolution: Number.isFinite(res) && res > 0 ? res : 100,
        inclination_deg: Number.isFinite(inc as number) ? inc : undefined,
        declination_deg: Number.isFinite(dec as number) ? dec : undefined,
        run_rte: Number.isFinite(inc as number) && Number.isFinite(dec as number),
        run_lineaments: true,
        run_depth: true,
        structural_index: Number(structuralIndex) || 1,
      });
      await onRefresh();
      const steps = (body.research_workflow?.steps as Array<{ ok?: boolean }> | undefined) || [];
      const failed = steps.filter((s) => s && s.ok === false).length;
      onNotice(
        failed
          ? `Research workflow finished for ${geoId} with ${failed} skipped/failed optional step(s). Review products below (NOT_VALIDATED).`
          : `Research workflow completed for ${geoId}. Derivatives, lineaments and depth results are dataset-specific (NOT_VALIDATED).`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Research workflow failed");
    } finally {
      onBusy(false);
    }
  };

  const runSurface = async () => {
    onBusy(true);
    onError("");
    try {
      await runGeologicalDepthSurface(geoId, { resolution_m: 100, power: 2 });
      await onRefresh();
      onNotice(
        "Independent depth/overburden IDW surface generated. Not derived from TMI.",
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Depth surface failed");
    } finally {
      onBusy(false);
    }
  };

  return (
    <section
      id="research-analysis"
      className="space-y-4 rounded-2xl border border-meadow bg-chalk p-4"
      data-testid="geophysical-research-analysis"
    >
      <div>
        <p className="font-mono text-[10px] uppercase tracking-widest text-leaf">
          Research analysis
        </p>
        <h2 className="mt-1 font-display text-xl text-ink">
          Magnetic structure &amp; depth to magnetic sources
        </h2>
        <p className="mt-2 max-w-3xl text-sm text-stone">
          Derivatives and candidate lineaments support structural interpretation.
          Depth estimators report <strong className="text-bark">depth to magnetic
          sources</strong>, not crystalline basement, unless independent geology
          supports that reading. Status remains NOT_VALIDATED.
        </p>
      </div>

      {lineamentFeatures.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-[12rem_minmax(0,1fr)]">
          <div className="rounded-xl border border-meadow/70 bg-mist/40 p-3">
            <p className="text-xs font-medium text-bark">Orientation rose (15°)</p>
            <svg
              viewBox="0 0 200 200"
              className="mt-2 h-40 w-40"
              role="img"
              aria-label="Candidate lineament orientation rose diagram"
              data-testid="lineament-rose-diagram"
            >
              <circle cx="100" cy="100" r="70" fill="none" stroke="#c9d4c0" />
              <circle cx="100" cy="100" r="35" fill="none" stroke="#d7e0cf" />
              {rose.petals.map((petal, i) => (
                <path
                  key={`${petal.label}-${i}`}
                  d={petal.path}
                  fill="rgba(61, 107, 74, 0.55)"
                  stroke="#3d6b4a"
                  strokeWidth="0.5"
                >
                  <title>
                    {petal.label}: {petal.count}
                  </title>
                </path>
              ))}
              <text x="100" y="14" textAnchor="middle" className="fill-stone" fontSize="10">
                N
              </text>
              <text x="190" y="104" textAnchor="middle" className="fill-stone" fontSize="10">
                E
              </text>
            </svg>
            <p className="mt-1 text-[10px] text-stone">
              Undirected azimuths mirrored. Candidates ≠ confirmed faults.
            </p>
          </div>
          <div className="text-sm text-stone">
            <p>
              {lineamentFeatures.length} candidate lineaments loaded. Export GeoJSON
              or CSV from the toolbar. Rose bins use 15° undirected sectors from
              measured azimuths.
            </p>
            {orientationTheme ? (
              <p className="mt-2 text-bark" data-testid="lineament-orientation-theme">
                {orientationTheme}. Derived from this survey&apos;s azimuths — not a
                hardcoded publication theme. Candidates are not confirmed faults.
              </p>
            ) : null}
          </div>
        </div>
      ) : (
        <p className="text-sm text-stone">
          Run candidate lineament extraction after edge-enhancing derivatives to
          populate the rose diagram.
        </p>
      )}

      {isTmi ? (
        <div className="space-y-3 rounded-xl border border-meadow/70 p-3">
          <h3 className="text-sm font-medium text-bark">Depth analysis controls</h3>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="text-xs">
              Euler structural index
              <input
                className="mt-1 w-full rounded-lg border border-meadow bg-mist px-3 py-2"
                value={structuralIndex}
                onChange={(e) => setStructuralIndex(e.target.value)}
              />
            </label>
            <label className="text-xs">
              Euler window (odd cells)
              <input
                className="mt-1 w-full rounded-lg border border-meadow bg-mist px-3 py-2"
                value={eulerWindow}
                onChange={(e) => setEulerWindow(e.target.value)}
              />
            </label>
            <label className="text-xs">
              Max depth cap (m, optional)
              <input
                className="mt-1 w-full rounded-lg border border-meadow bg-mist px-3 py-2"
                value={maxDepth}
                onChange={(e) => setMaxDepth(e.target.value)}
                placeholder="auto"
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || dataset.validation_status !== "validated"}
              onClick={() => void runFullWorkflow()}
              className="rounded-xl border border-meadow bg-moss px-4 py-2 text-sm text-chalk disabled:opacity-50"
              data-testid="run-research-workflow"
            >
              Run full research workflow
            </button>
            <button
              type="button"
              disabled={busy || dataset.validation_status !== "validated"}
              onClick={() => void runDepth()}
              className="rounded-xl border border-meadow bg-chalk px-4 py-2 text-sm text-bark disabled:opacity-50"
              data-testid="run-depth-analysis"
            >
              Depth analysis only
            </button>
          </div>
          <p className="text-xs text-stone">
            Results are computed and stored only for dataset <code>{geoId}</code>.
            Requires validated TMI with CRS and spacing. Suitability checks block
            sparse or poorly referenced surveys. RTE is skipped unless inclination
            and declination are declared for this survey (Abeokuta preset values are
            not silently reused).
          </p>
        </div>
      ) : null}

      {comparisonRows.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-meadow/70">
          <table className="min-w-full text-left text-sm" data-testid="depth-comparison-table">
            <thead className="bg-mist text-xs uppercase tracking-wide text-stone">
              <tr>
                <th className="px-3 py-2">Method</th>
                <th className="px-3 py-2">Accepted</th>
                <th className="px-3 py-2">Rejected</th>
                <th className="px-3 py-2">Mean depth (m)</th>
                <th className="px-3 py-2">Median (m)</th>
                <th className="px-3 py-2">Range (m)</th>
              </tr>
            </thead>
            <tbody>
              {comparisonRows.map((row) => (
                <tr key={String(row.operation)} className="border-t border-meadow/50">
                  <td className="px-3 py-2 text-bark">
                    {String(row.method || row.operation)}
                  </td>
                  <td className="px-3 py-2">{String(row.n_accepted ?? "—")}</td>
                  <td className="px-3 py-2">{String(row.n_rejected ?? "—")}</td>
                  <td className="px-3 py-2">{num(row.depth_m_mean)}</td>
                  <td className="px-3 py-2">{num(row.depth_m_median)}</td>
                  <td className="px-3 py-2">
                    {num(row.depth_m_min)}–{num(row.depth_m_max)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-meadow/50 px-3 py-2 text-xs text-stone">
            Side-by-side only — do not merge incompatible depth estimators into one
            basement surface.
          </p>
        </div>
      ) : null}

      {isDepthObs ? (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-sm text-amber-950">
          <h3 className="font-medium">Independent depth / overburden surface</h3>
          <p>
            This dataset is declared as {family}. IDW interpolation uses the uploaded
            observation points only — never TMI formulas.
          </p>
          <button
            type="button"
            disabled={busy || dataset.validation_status !== "validated"}
            onClick={() => void runSurface()}
            className="rounded-xl border border-amber-300 bg-chalk px-4 py-2 text-sm text-bark disabled:opacity-50"
            data-testid="run-depth-surface"
          >
            Interpolate observation surface
          </button>
        </div>
      ) : (
        <p className="text-xs text-stone">
          A defensible overburden thickness map cannot be generated from magnetic data
          alone. Upload independently measured depth or thickness observations as a
          separate catalogue dataset.
        </p>
      )}
    </section>
  );
}
