/**
 * Compose a publication-style map image from an existing survey canvas.
 * Output is a rendered raster (PNG/JPEG), not a georeferenced GeoTIFF.
 */

export type MapExportLayout = {
  title: string;
  subtitle?: string | null;
  crsLabel?: string | null;
  valueRangeLabel?: string | null;
  units?: string | null;
  sourceLabel?: string | null;
  resolutionLabel?: string | null;
  processedAt?: string | null;
  northLabel?: string;
  disclaimer?: string | null;
};

export type MapExportFormat = "png" | "jpeg";

const MARGIN = 28;
const HEADER = 72;
const FOOTER = 86;

export function composeMapExportCanvas(
  source: HTMLCanvasElement,
  layout: MapExportLayout,
): HTMLCanvasElement {
  const mapW = source.width;
  const mapH = source.height;
  const out = document.createElement("canvas");
  out.width = mapW + MARGIN * 2;
  out.height = mapH + HEADER + FOOTER + MARGIN;
  const ctx = out.getContext("2d");
  if (!ctx) return out;

  ctx.fillStyle = "#f7f4ec";
  ctx.fillRect(0, 0, out.width, out.height);

  ctx.fillStyle = "#1f2a24";
  ctx.font = "600 22px Georgia, 'Times New Roman', serif";
  ctx.fillText(layout.title || "Geophysical map", MARGIN, 34);
  ctx.font = "13px ui-sans-serif, system-ui, sans-serif";
  ctx.fillStyle = "#5c6b5f";
  const sub =
    layout.subtitle ||
    [layout.crsLabel, layout.resolutionLabel].filter(Boolean).join(" · ");
  if (sub) ctx.fillText(sub, MARGIN, 56);

  ctx.fillStyle = "#dfe8d8";
  ctx.fillRect(MARGIN - 4, HEADER - 4, mapW + 8, mapH + 8);
  ctx.drawImage(source, MARGIN, HEADER);

  // North indicator
  ctx.fillStyle = "#1f2a24";
  ctx.font = "600 12px ui-sans-serif, system-ui, sans-serif";
  const nx = out.width - MARGIN - 18;
  const ny = HEADER + 22;
  ctx.fillText(layout.northLabel || "N", nx, ny);
  ctx.beginPath();
  ctx.moveTo(nx + 4, ny + 6);
  ctx.lineTo(nx + 4, ny + 28);
  ctx.strokeStyle = "#1f2a24";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(nx + 4, ny + 6);
  ctx.lineTo(nx - 4, ny + 16);
  ctx.lineTo(nx + 12, ny + 16);
  ctx.closePath();
  ctx.fill();

  const footerY = HEADER + mapH + 22;
  ctx.fillStyle = "#1f2a24";
  ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
  const legendBits = [
    layout.valueRangeLabel,
    layout.units ? `units ${layout.units}` : null,
    layout.sourceLabel,
    layout.processedAt ? `processed ${layout.processedAt}` : null,
  ].filter(Boolean);
  ctx.fillText(legendBits.join(" · ") || "Legend derived from available product statistics", MARGIN, footerY);

  // Simple scale bar approximation (assumes source already has equal aspect)
  ctx.strokeStyle = "#1f2a24";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(MARGIN, footerY + 18);
  ctx.lineTo(MARGIN + 96, footerY + 18);
  ctx.stroke();
  ctx.font = "11px ui-monospace, monospace";
  ctx.fillText("Scale from map view (see on-screen scale bar)", MARGIN, footerY + 34);

  ctx.fillStyle = "#5c6b5f";
  ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText(
    layout.disclaimer ||
      "Rendered map image — not a georeferenced GeoTIFF. Candidate lineaments are not confirmed faults. NOT_VALIDATED.",
    MARGIN,
    footerY + 52,
  );

  return out;
}

export function downloadComposedMap(
  source: HTMLCanvasElement,
  layout: MapExportLayout,
  format: MapExportFormat,
  filenameBase: string,
): void {
  const composed = composeMapExportCanvas(source, layout);
  const mime = format === "jpeg" ? "image/jpeg" : "image/png";
  const quality = format === "jpeg" ? 0.92 : undefined;
  const href = composed.toDataURL(mime, quality);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = `${filenameBase}.${format === "jpeg" ? "jpg" : "png"}`;
  anchor.click();
}
