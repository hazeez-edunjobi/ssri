/**
 * Geophysical research HTML report — catalogue datasets, not Stage 2.5 assess.
 * Only includes sections supported by provided payloads. No invented citations.
 */

import type {
  GeologicalDataset,
  InspectReport,
  MagneticProducts,
  ValidationReport,
} from "./geologicalApi.ts";
import {
  measurementFamily,
  measurementTypeBlurb,
  measurementTypeLabel,
  presentGeologicalProductCards,
  presentGlanceStats,
  presentProcessingHistory,
} from "./geologicalPresentation.ts";

export type GeophysicalReportInput = {
  dataset: GeologicalDataset;
  inspect?: InspectReport | null;
  validation?: ValidationReport | null;
  magnetic?: MagneticProducts | null;
  lineamentCount?: number | null;
  mapImageDataUrl?: string | null;
  depthAnalysis?: Record<string, unknown> | null;
  generatedAt?: string;
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function section(title: string, body: string): string {
  if (!body.trim()) return "";
  return `<section><h2>${escapeHtml(title)}</h2>${body}</section>`;
}

export function buildGeophysicalResearchReportHtml(
  input: GeophysicalReportInput,
): string {
  const ds = input.dataset;
  const generatedAt = input.generatedAt || new Date().toISOString();
  const glance = presentGlanceStats({
    dataset: ds,
    validation: input.validation || null,
    magnetic: input.magnetic || null,
  });
  const history = presentProcessingHistory(input.magnetic || null, ds);
  const products = presentGeologicalProductCards(input.magnetic || null);
  const bbox = ds.display_bbox_wgs84;

  const overview = `
    <p><strong>Dataset:</strong> ${escapeHtml(ds.display_name)}</p>
    <p><strong>Catalogue ID:</strong> ${escapeHtml(ds.geo_id)}</p>
    <p><strong>Measurement:</strong> ${escapeHtml(measurementTypeLabel(ds.measurement_type))}</p>
    <p>${escapeHtml(measurementTypeBlurb(ds.measurement_type))}</p>
    <p><strong>Source / client:</strong> ${escapeHtml(ds.source_client || "Not declared")}</p>
    <p><strong>Original file:</strong> ${escapeHtml(ds.original_filename || "—")}</p>
    <p><strong>Uploaded:</strong> ${escapeHtml(ds.uploaded_at || "—")}</p>
  `;

  const spatial = `
    <p><strong>Source CRS:</strong> ${escapeHtml(ds.crs || "undeclared")}</p>
    <p><strong>Processing CRS:</strong> ${escapeHtml(ds.working_crs || "—")}</p>
    <p><strong>Units:</strong> ${escapeHtml(ds.units || "—")}</p>
    <p><strong>Coverage:</strong> ${
      bbox && bbox.length === 4
        ? escapeHtml(
            `WGS84 ${bbox[0].toFixed(4)}–${bbox[2].toFixed(4)}°E, ${bbox[1].toFixed(4)}–${bbox[3].toFixed(4)}°N`,
          )
        : "Display footprint not yet verified"
    }</p>
    <p><strong>Cell size:</strong> ${
      ds.grid_spacing_x != null
        ? escapeHtml(`${ds.grid_spacing_x} ${ds.grid_spacing_units || "m"}`)
        : "—"
    }</p>
  `;

  const statsRows = glance
    .map(
      (row) =>
        `<tr><th>${escapeHtml(row.label)}</th><td>${escapeHtml(row.value)}</td></tr>`,
    )
    .join("");

  const validationChecks = (input.validation?.checks || [])
    .map(
      (c) =>
        `<li><strong>${escapeHtml(c.status)}</strong> ${escapeHtml(c.name)} — ${escapeHtml(c.message)}</li>`,
    )
    .join("");

  const productList = products
    .map(
      (p) =>
        `<li>${escapeHtml(p.title || p.operation)}${
          p.preview_exists ? " (preview available)" : ""
        }${p.geotiff_exists ? " (GeoTIFF available)" : ""}</li>`,
    )
    .join("");

  const historyList = history
    .map(
      (h) =>
        `<li><strong>${escapeHtml(h.title)}</strong> — ${escapeHtml(h.detail)}${
          h.at ? ` (${escapeHtml(h.at)})` : ""
        }</li>`,
    )
    .join("");

  const mapBlock = input.mapImageDataUrl
    ? `<figure><img src="${input.mapImageDataUrl}" alt="Geophysical map export" style="max-width:100%;border:1px solid #c9d4c0"/><figcaption>Rendered map image (not a GeoTIFF).</figcaption></figure>`
    : `<p class="muted">No map image was attached to this report. Export a PNG from Map Explorer and regenerate if needed.</p>`;

  const lineaments =
    input.lineamentCount != null
      ? `<p><strong>Candidate magnetic lineaments:</strong> ${escapeHtml(String(input.lineamentCount))}. These are edge-enhanced magnetic trends, not confirmed faults or fractures.</p>`
      : "";

  const familyKey = measurementFamily(ds.measurement_type);
  const depthOrOverburden =
    familyKey === "depth" || familyKey === "overburden"
      ? `<p><strong>Interpreted subsurface product:</strong> ${escapeHtml(measurementTypeLabel(ds.measurement_type))}.</p>
         <p>Units: ${escapeHtml(ds.units || "undeclared")}. Provenance and interpretation methodology must come from the data provider — SSRI does not convert TMI or gravity into depth or thickness by arbitrary formula.</p>
         <p>Depth to basement and overburden thickness are related but not interchangeable; this report preserves the declared measurement type <code>${escapeHtml(ds.measurement_type || "undeclared")}</code>.</p>`
      : `<p class="muted">No independent depth/overburden observation dataset is attached. A defensible overburden thickness map cannot be generated from magnetic data alone.</p>`;

  const depthAnalysis = input.depthAnalysis;
  const depthRows = Array.isArray(
    (depthAnalysis?.comparison as { rows?: unknown } | undefined)?.rows,
  )
    ? (
        (depthAnalysis!.comparison as { rows: Array<Record<string, unknown>> })
          .rows
      )
    : [];
  const depthAnalysisHtml = depthRows.length
    ? `<p>Depth estimators report <strong>depth to magnetic sources</strong>, not crystalline basement by default. Methods are compared side-by-side and not averaged.</p>
       <table><tr><th>Method</th><th>Accepted</th><th>Rejected</th><th>Mean (m)</th><th>Median (m)</th></tr>
       ${depthRows
         .map(
           (row) =>
             `<tr><td>${escapeHtml(String(row.method || row.operation || ""))}</td>
              <td>${escapeHtml(String(row.n_accepted ?? "—"))}</td>
              <td>${escapeHtml(String(row.n_rejected ?? "—"))}</td>
              <td>${escapeHtml(String(row.depth_m_mean ?? "—"))}</td>
              <td>${escapeHtml(String(row.depth_m_median ?? "—"))}</td></tr>`,
         )
         .join("")}
       </table>
       <p class="muted">Method names referenced: Spector and Grant (1970); Reid et al. (1990); Thurston and Smith (1997). No fabricated DOIs.</p>`
    : `<p class="muted">No depth-to-magnetic-source analysis artifacts were attached to this report.</p>`;

  const methodology = `
    <ul>
      <li>TMI gridding and Fourier derivatives (FVD, THG/THD, analytic signal, tilt) as documented in processing history.</li>
      <li>Candidate magnetic lineaments from edge-enhanced ridges — not confirmed faults.</li>
      <li>Spectral depth: ln P(k) ≈ A − 2z k ⇒ z = −slope/2 (angular wavenumber).</li>
      <li>Euler: windowed 3D deconvolution with operator-selected structural index.</li>
      <li>SPI: z ≈ 1/|∇TDR| under contact/thin-edge assumptions when enabled.</li>
      <li>Independent overburden/depth surfaces use IDW on declared observation points only.</li>
    </ul>
  `;

  const limitations = `
    <ul>
      <li>scientific_validation_status remains <strong>NOT_VALIDATED</strong>.</li>
      <li>Catalogue products are for reporting and spatial context; they do not replace the live 13-channel assess stack.</li>
      <li>Client TMI is distinct from EMAG2 magnetics used in assessment acquisition.</li>
      <li>Depth or overburden values are never invented from TMI or gravity by arbitrary formula in this report.</li>
      <li>No peer-reviewed citations are fabricated here.</li>
    </ul>
  `;

  const technical = `
    <ul>
      <li>geo_id: ${escapeHtml(ds.geo_id)}</li>
      <li>asset_kind: ${escapeHtml(ds.asset_kind)}</li>
      <li>validation_status: ${escapeHtml(ds.validation_status)}</li>
      <li>activation_status: ${escapeHtml(ds.activation_status)}</li>
      <li>processing_status: ${escapeHtml(ds.processing_status || "—")}</li>
      <li>content_sha256: ${escapeHtml(ds.content_sha256 || "—")}</li>
      <li>inspect row_count: ${escapeHtml(String(input.inspect?.row_count ?? "—"))}</li>
    </ul>
  `;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(ds.display_name)} — Geophysical research report</title>
<style>
  body { font-family: Georgia, 'Times New Roman', serif; color: #1f2a24; margin: 32px; line-height: 1.45; }
  h1 { font-size: 1.6rem; margin-bottom: 0.25rem; }
  h2 { font-size: 1.15rem; margin-top: 1.6rem; border-bottom: 1px solid #c9d4c0; padding-bottom: 0.25rem; }
  .muted { color: #5c6b5f; font-size: 0.92rem; }
  .badge { display: inline-block; border: 1px solid #c9d4c0; padding: 0.2rem 0.55rem; border-radius: 999px; font-size: 0.8rem; }
  table { border-collapse: collapse; width: 100%; margin-top: 0.5rem; }
  th, td { border: 1px solid #d7e0cf; padding: 0.35rem 0.5rem; text-align: left; }
  th { width: 30%; background: #eef3ea; }
  details { margin-top: 1rem; }
  @media print { body { margin: 12mm; } }
</style>
</head>
<body>
  <p class="badge">NOT_VALIDATED · geophysical catalogue report</p>
  <h1>${escapeHtml(ds.display_name)}</h1>
  <p class="muted">Generated ${escapeHtml(generatedAt)} · SSRI Geophysical Datasets</p>
  ${section("1. Overview", overview)}
  ${section("2. Spatial reference and coverage", spatial)}
  ${section("3. Dataset statistics", statsRows ? `<table>${statsRows}</table>` : "<p class='muted'>No statistics available yet.</p>")}
  ${section("4. Validation", validationChecks ? `<ul>${validationChecks}</ul>` : "<p class='muted'>Validation not run or no checks recorded.</p>")}
  ${section("5. Processing methodology", historyList ? `<ul>${historyList}</ul>` : "<p class='muted'>No processing history recorded.</p>")}
  ${section("6. Geophysical products", productList ? `<ul>${productList}</ul>` : "<p class='muted'>No magnetic products listed.</p>")}
  ${section("7. Map figure", mapBlock)}
  ${section("8. Mathematical methodology", methodology)}
  ${section("9. Candidate structural lineaments", lineaments)}
  ${section("10. Depth to magnetic sources", depthAnalysisHtml)}
  ${section("11. Independent depth / overburden products", depthOrOverburden)}
  ${section("12. Limitations and uncertainty", limitations)}
  <details>
    <summary>Technical appendix / reproducibility</summary>
    ${technical}
    <p class="muted">Processing parameters and checksums are stored with derived products under working/derived/. Status remains NOT_VALIDATED.</p>
  </details>
  <p class="muted">Print this page to PDF from the browser for a publication draft. Prefer GeoTIFF downloads for georeferenced rasters.</p>
</body>
</html>`;
}

export function downloadGeophysicalReportHtml(
  html: string,
  filenameBase: string,
): void {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${filenameBase}.html`;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Opens the report in a new window so the operator can Print → Save as PDF. */
export function openGeophysicalReportPrintDraft(html: string): void {
  const win = window.open("", "_blank", "noopener,noreferrer");
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  window.setTimeout(() => {
    try {
      win.print();
    } catch {
      /* print may be blocked; operator can still use browser Print */
    }
  }, 250);
}
