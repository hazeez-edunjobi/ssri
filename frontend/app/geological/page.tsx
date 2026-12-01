"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { PlatformShell } from "@/components/platform/PlatformShell";
import {
  createGeologicalDataset,
  listGeologicalDatasets,
  queryGeologicalCoverage,
  uploadGeologicalFile,
  type GeologicalDataset,
} from "@/lib/geologicalApi";
import {
  catalogueCoverageLabel,
  measurementFamily,
  measurementTypeLabel,
} from "@/lib/geologicalPresentation";

const PAGE_SIZE = 20;

export default function GeologicalListPage() {
  const [datasets, setDatasets] = useState<GeologicalDataset[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [lastUploadedId, setLastUploadedId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [assetKind, setAssetKind] = useState<"point_grid_csv" | "vector_lineament">(
    "point_grid_csv",
  );
  const [sourceClient, setSourceClient] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [filterKind, setFilterKind] = useState<string>("");
  // Coverage probe
  const [bboxText, setBboxText] = useState("2.9,6.9,3.6,7.6");
  const [aoiCrs, setAoiCrs] = useState("EPSG:4326");
  const [coverage, setCoverage] = useState<Record<string, unknown> | null>(null);

  const reload = useCallback((nextOffset = 0, kind = filterKind) => {
    setError(null);
    listGeologicalDatasets({
      limit: PAGE_SIZE,
      offset: nextOffset,
      asset_kind: kind || undefined,
    })
      .then((body) => {
        setDatasets(body.datasets);
        setTotal(body.total);
        setOffset(body.offset);
        setLoading(false);
      })
      .catch((err: Error) => {
        setError(err.message);
        setLoading(false);
      });
  }, [filterKind]);

  useEffect(() => {
    let cancelled = false;
    listGeologicalDatasets({
      limit: PAGE_SIZE,
      offset: 0,
      asset_kind: filterKind || undefined,
    })
      .then((body) => {
        if (cancelled) return;
        setDatasets(body.datasets);
        setTotal(body.total);
        setOffset(body.offset);
        setLoading(false);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setError(err.message);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filterKind]);

  async function onCreateAndUpload(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    if (!displayName.trim()) {
      setError("Give the dataset a display name.");
      return;
    }
    if (!file) {
      setError("Choose a file to upload.");
      return;
    }
    setUploading(true);
    setProgress(0);
    try {
      const created = await createGeologicalDataset({
        display_name: displayName.trim(),
        asset_kind: assetKind,
        source_client: sourceClient.trim(),
      });
      const geoId = created.dataset.geo_id;
      await uploadGeologicalFile(geoId, file, setProgress);
      setLastUploadedId(geoId);
      setSuccess(
        file.name.toLowerCase().includes("abeokuta") ||
          file.name.toLowerCase().includes("260")
          ? `Uploaded as ${geoId}. Open the workspace and click “Apply Abeokuta TMI metadata” (X=easting, Y=northing, Z=TMI; source EPSG:32632 → processing EPSG:32631 → display EPSG:4326). Stay in Geophysical Datasets — do not create a Stage 2.5 entry under Datasets.`
          : `Uploaded as ${geoId}. Open the workspace to declare columns, source CRS, and measurement type before validation. Stay in Geophysical Datasets — Datasets is only for Stage 2.5 training packages.`,
      );
      setDisplayName("");
      setFile(null);
      setProgress(0);
      reload(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function onCoverage(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setCoverage(null);
    const parts = bboxText.split(",").map((p) => Number(p.trim()));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) {
      setError("AOI bbox must be four numbers: xmin,ymin,xmax,ymax");
      return;
    }
    try {
      const body = await queryGeologicalCoverage({
        aoi_bbox: parts,
        aoi_crs: aoiCrs || undefined,
      });
      setCoverage(body.coverage);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Coverage query failed");
    }
  }

  return (
    <PlatformShell>
      <h1 className="font-display text-2xl">Geophysical Datasets</h1>
      <p className="mt-2 max-w-2xl text-sm text-stone">
        Upload, validate and explore client geophysical surveys (TMI, gravity where
        declared, depth/overburden point grids, and candidate lineament vectors). This
        catalogue is separate from Stage 2.5 training under Datasets. Client TMI is not
        the live EMAG2 magnetics channel and does not change hazard scores by itself.
        Mutations require an <strong className="font-medium text-ink">operator or admin</strong>{" "}
        session (or <code className="text-xs">manage_geological</code>). Status remains{" "}
        <strong className="font-medium text-ink">NOT_VALIDATED</strong>.
      </p>

      <div className="mt-4 rounded-2xl border border-leaf/30 bg-mist/40 p-4 text-sm text-bark">
        <p className="font-medium">Before you upload</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-stone">
          <li>
            Point-grid CSV needs coordinate columns (X/Y or easting/northing) and one
            measurement column. Declare column roles, units, and CRS on the dataset
            detail page — values are not guessed from filenames.
          </li>
          <li>
            For <strong>total magnetic intensity</strong>, Z must be TMI (typically nT).
            SSRI never reinterprets TMI as elevation, basement depth, or overburden.
          </li>
          <li>
            You must set the <strong>source CRS</strong> (EPSG). SSRI never assumes
            EPSG:4326. For Abeokuta Sheet 260 use the publication preset (source
            EPSG:32632 → processing EPSG:32631 → display EPSG:4326). Other surveys keep
            their declared CRS; geomagnetic inclination/declination must be supplied for
            RTE.
          </li>
          <li>
            Validation checks coordinates, units, duplicates, missing/invalid values,
            grid regularity/spacing, and sampling density. Outcomes: Ready / Ready with
            warnings / Blocked.
          </li>
          <li>
            The original upload is preserved immutable. Analysis writes only under that
            dataset&apos;s derived folder — Abeokuta is a reference case, not a default
            result set for other surveys.
          </li>
        </ul>
      </div>

      <form
        onSubmit={onCreateAndUpload}
        className="mt-6 grid gap-3 rounded-2xl border border-meadow bg-chalk p-5 md:grid-cols-2"
      >
        <label className="text-xs">
          Display name
          <input
            className="mt-1 w-full rounded-lg border border-meadow bg-mist px-3 py-2"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />
        </label>
        <label className="text-xs">
          Asset kind
          <select
            className="mt-1 w-full rounded-lg border border-meadow bg-mist px-3 py-2"
            value={assetKind}
            onChange={(e) =>
              setAssetKind(e.target.value as "point_grid_csv" | "vector_lineament")
            }
          >
            <option value="point_grid_csv">
              Point-grid CSV (TMI / gravity / depth / overburden)
            </option>
            <option value="vector_lineament">Candidate lineament vectors</option>
          </select>
        </label>
        <label className="text-xs">
          Source / client
          <input
            className="mt-1 w-full rounded-lg border border-meadow bg-mist px-3 py-2"
            value={sourceClient}
            onChange={(e) => setSourceClient(e.target.value)}
          />
        </label>
        <label className="text-xs">
          File
          <input
            className="mt-1 w-full text-sm"
            type="file"
            accept={
              assetKind === "vector_lineament"
                ? ".geojson,.json,.zip,.gpkg"
                : ".csv,text/csv"
            }
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <button
          className="rounded-xl bg-leaf px-4 py-2 text-sm text-chalk disabled:opacity-50 md:col-span-2 md:w-fit"
          type="submit"
          disabled={uploading}
        >
          {uploading ? `Uploading… ${Math.round(progress * 100)}%` : "Create & upload"}
        </button>
      </form>

      {error && <p className="mt-4 text-sm text-amber-900">{error}</p>}
      {success && (
        <div className="mt-4 space-y-2 rounded-xl border border-leaf/30 bg-leaf/10 px-3 py-3 text-sm text-moss">
          <p>{success}</p>
          {lastUploadedId && (
            <Link
              href={`/geological/${lastUploadedId}`}
              className="inline-flex rounded-lg bg-moss px-3 py-1.5 text-xs text-chalk"
              data-testid="open-uploaded-geological-dataset"
            >
              Open dataset workspace
            </Link>
          )}
        </div>
      )}

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <label className="text-xs">
          Filter kind
          <select
            className="ml-2 rounded-lg border border-meadow bg-mist px-2 py-1"
            value={filterKind}
            onChange={(e) => setFilterKind(e.target.value)}
          >
            <option value="">All</option>
            <option value="point_grid_csv">Point-grid CSV</option>
            <option value="vector_lineament">Lineaments</option>
          </select>
        </label>
        <span className="text-xs text-stone">
          {total} dataset{total === 1 ? "" : "s"}
        </span>
      </div>

      {loading ? (
        <p className="mt-6 text-sm text-stone">Loading catalogue…</p>
      ) : datasets.length === 0 ? (
        <p className="mt-6 text-sm text-stone">
          No geophysical datasets yet. Upload a point-grid CSV or lineament file above.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-meadow rounded-2xl border border-meadow bg-chalk">
          {datasets.map((ds) => {
            const family = measurementFamily(ds.measurement_type);
            return (
              <li key={ds.geo_id}>
                <Link
                  href={`/geological/${ds.geo_id}`}
                  className="flex flex-col gap-2 px-4 py-3 text-sm hover:bg-meadow/70 md:flex-row md:items-center md:justify-between"
                  data-testid="geophysical-catalogue-row"
                >
                  <span className="min-w-0">
                    <span className="font-medium text-bark">{ds.display_name}</span>
                    <span className="ml-2 font-mono text-[11px] text-stone">
                      {ds.geo_id}
                    </span>
                    <span className="mt-1 flex flex-wrap gap-1.5">
                      <span
                        className={
                          family === "tmi"
                            ? "rounded-full border border-leaf/40 bg-leaf/10 px-2 py-0.5 text-[10px] text-moss"
                            : family === "gravity"
                              ? "rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] text-sky-900"
                              : family === "depth" || family === "overburden"
                                ? "rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] text-amber-950"
                                : family === "lineament"
                                  ? "rounded-full border border-meadow bg-mist px-2 py-0.5 text-[10px] text-bark"
                                  : "rounded-full border border-meadow bg-mist px-2 py-0.5 text-[10px] text-stone"
                        }
                      >
                        {measurementTypeLabel(ds.measurement_type)}
                      </span>
                      <span className="rounded-full border border-meadow bg-chalk px-2 py-0.5 text-[10px] text-stone">
                        {ds.validation_status}
                      </span>
                      <span className="rounded-full border border-meadow bg-chalk px-2 py-0.5 text-[10px] text-stone">
                        {ds.activation_status}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-stone md:max-w-sm md:text-right">
                    CRS {ds.crs || "undeclared"}
                    {ds.working_crs ? ` → ${ds.working_crs}` : ""}
                    <br />
                    {catalogueCoverageLabel(ds)}
                    <br />
                    {ds.source_client || "Source undeclared"} ·{" "}
                    {ds.processing_status || "not processed"}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {total > PAGE_SIZE && (
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            className="rounded-lg border border-meadow px-3 py-1 text-xs disabled:opacity-40"
            disabled={offset <= 0}
            onClick={() => reload(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </button>
          <button
            type="button"
            className="rounded-lg border border-meadow px-3 py-1 text-xs disabled:opacity-40"
            disabled={offset + PAGE_SIZE >= total}
            onClick={() => reload(offset + PAGE_SIZE)}
          >
            Next
          </button>
        </div>
      )}

      <section className="mt-12">
        <h2 className="font-display text-xl">AOI bounding-box intersection</h2>
        <p className="mt-1 text-sm text-stone">
          Reports axis-aligned bounding-box overlap between the AOI and each
          activated, validated dataset footprint. This is not valid-cell or
          non-NoData coverage of the AOI. Does not change live risk scores.
        </p>
        <form onSubmit={onCoverage} className="mt-4 grid gap-3 md:grid-cols-3">
          <label className="text-xs md:col-span-2">
            AOI bbox (xmin,ymin,xmax,ymax)
            <input
              className="mt-1 w-full rounded-lg border border-meadow bg-mist px-3 py-2"
              value={bboxText}
              onChange={(e) => setBboxText(e.target.value)}
            />
          </label>
          <label className="text-xs">
            AOI CRS (must be comparable to dataset CRS)
            <input
              className="mt-1 w-full rounded-lg border border-meadow bg-mist px-3 py-2"
              value={aoiCrs}
              onChange={(e) => setAoiCrs(e.target.value)}
              placeholder="e.g. EPSG:32631"
            />
          </label>
          <button
            type="submit"
            className="rounded-xl border border-meadow px-4 py-2 text-sm md:w-fit"
          >
            Query bbox intersection
          </button>
        </form>
        {coverage && (
          <CoverageSummary coverage={coverage} />
        )}
      </section>
    </PlatformShell>
  );
}

function CoverageSummary({ coverage }: { coverage: Record<string, unknown> }) {
  const metric = String(coverage.coverage_metric || "aoi_bbox_intersection");
  const matches = Array.isArray(coverage.matches)
    ? (coverage.matches as Array<Record<string, unknown>>)
    : Array.isArray(coverage.datasets)
      ? (coverage.datasets as Array<Record<string, unknown>>)
      : [];
  return (
    <div className="mt-4 space-y-3 rounded-2xl border border-meadow bg-chalk p-4">
      <p className="text-xs text-stone">
        Metric: {metric}. Fractions are bbox overlap ratios, not valid-data percentages.
      </p>
      {matches.length === 0 ? (
        <p className="text-sm text-stone">No intersecting activated datasets for this AOI.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {matches.slice(0, 40).map((row, index) => (
            <li
              key={String(row.geo_id || row.dataset_id || index)}
              className="flex flex-wrap items-baseline justify-between gap-2 border-b border-meadow/50 pb-2"
            >
              <span className="font-medium text-bark">
                {String(row.display_name || row.geo_id || "Dataset")}
              </span>
              <span className="text-xs text-stone">
                {row.overlap_fraction != null
                  ? `overlap ${Number(row.overlap_fraction).toFixed(3)}`
                  : row.intersection_area != null
                    ? `intersection ${String(row.intersection_area)}`
                    : "match"}
                {row.measurement_type
                  ? ` · ${measurementTypeLabel(String(row.measurement_type))}`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      <details className="text-xs text-stone">
        <summary className="cursor-pointer text-moss">Technical coverage payload</summary>
        <pre className="mt-2 max-h-64 overflow-auto rounded-xl border border-meadow bg-mist p-3">
          {JSON.stringify(coverage, null, 2)}
        </pre>
      </details>
    </div>
  );
}
