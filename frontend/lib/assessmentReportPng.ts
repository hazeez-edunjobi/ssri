/**
 * Publication-style assessment report as PNG — drawn from report data, not a
 * dashboard screenshot. Scores remain relative susceptibility rankings.
 */

import type { AssessResponse, ShellSettings } from "./api";
import {
  buildConditioningGroups,
  geologicalContextLines,
} from "./conditioning.ts";

export type AssessmentReportPngInput = {
  result: AssessResponse;
  locationLabel: string | null;
  point?: { latitude: number; longitude: number } | null;
  projectedPoint?: {
    crs: string;
    x: number;
    y: number;
    axis_order: string;
  } | null;
  settings?: ShellSettings | null;
  generatedAt?: Date;
  presentationDemo?: boolean;
};

export type ReportLine = { text: string; style: "h1" | "h2" | "body" | "mono" | "muted" | "badge" };

function noteValue(notes: string[], key: string): string | null {
  const prefix = `${key}=`;
  const found = notes.find((n) => n.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

function scoreOf(profile: {
  score?: number | null;
  susceptibility_score?: number;
}): number | null {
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

function isScoreAllowed(profile: {
  gate_status?: string | null;
  preview_unevaluated_scores?: boolean;
}): boolean {
  const gate = profile.gate_status;
  if (gate == null) return true;
  if (gate === "evaluated") return true;
  return Boolean(profile.preview_unevaluated_scores);
}

/** Pure layout lines for tests and canvas rendering. */
export function buildAssessmentReportLines(
  input: AssessmentReportPngInput,
): ReportLine[] {
  const { result, locationLabel, point, projectedPoint, settings, presentationDemo } =
    input;
  const generatedAt = (input.generatedAt ?? new Date()).toISOString();
  const notes = result.notes ?? [];
  const lines: ReportLine[] = [];

  lines.push({ text: "SSRI assessment report", style: "h1" });
  lines.push({
    text: "NOT_VALIDATED · relative susceptibility rankings (not calibrated probabilities)",
    style: "badge",
  });
  if (presentationDemo) {
    lines.push({
      text: "Assessment Preview — demonstration scenario, not live field verification",
      style: "muted",
    });
  }
  lines.push({
    text: `Assessment ${result.assessment_id} · generated ${generatedAt}`,
    style: "mono",
  });

  lines.push({ text: "Location & CRS", style: "h2" });
  lines.push({
    text: `AOI: ${locationLabel ?? "not provided"}`,
    style: "body",
  });
  lines.push({
    text: point
      ? `WGS84: ${point.latitude.toFixed(6)}°N, ${point.longitude.toFixed(6)}°E`
      : "WGS84: not provided",
    style: "mono",
  });
  lines.push({
    text: `Training / assess CRS: ${noteValue(notes, "assess_crs") ?? result.spatial_output_crs ?? "not reported"}`,
    style: "mono",
  });
  if (projectedPoint) {
    lines.push({
      text: `${projectedPoint.crs}: x ${projectedPoint.x.toFixed(3)}, y ${projectedPoint.y.toFixed(3)} (${projectedPoint.axis_order})`,
      style: "mono",
    });
  }

  lines.push({ text: "Susceptibility scores", style: "h2" });
  lines.push({
    text: "Scores are relative susceptibility rankings within the model domain — not calibrated hazard probabilities or severity.",
    style: "muted",
  });
  for (const profile of result.hazard_profiles ?? []) {
    const allowed = isScoreAllowed(profile);
    const score = scoreOf(profile);
    const scoreText =
      allowed && score != null
        ? `${(score * 100).toFixed(1)}% relative ranking`
        : "withheld";
    lines.push({
      text: `${profile.hazard_type}: ${scoreText} · gate ${profile.gate_status ?? "—"}`,
      style: "body",
    });
    if (profile.primary_drivers && profile.primary_drivers.length > 0) {
      lines.push({
        text: `  Contributing features: ${profile.primary_drivers.join(", ")}`,
        style: "muted",
      });
    }
    // Do not render unavailable Monte Carlo credible intervals.
  }

  lines.push({ text: "Geological catalogue & conditioning", style: "h2" });
  const geoLines = geologicalContextLines(result.conditioning_features);
  if (geoLines.length === 0) {
    lines.push({
      text: "No intersecting geological catalogue context for this AOI.",
      style: "muted",
    });
  } else {
    for (const gl of geoLines) {
      lines.push({ text: gl, style: "body" });
    }
  }
  for (const group of buildConditioningGroups(result.conditioning_features)) {
    lines.push({ text: group.title, style: "body" });
    for (const metric of group.metrics) {
      const detail =
        metric.status === "available"
          ? `${metric.valueText}${metric.unit ? ` ${metric.unit}` : ""}`
          : `${metric.valueText}${metric.unit ? ` (expected unit: ${metric.unit})` : ""} — ${metric.status}`;
      lines.push({
        text: `  ${metric.label}: ${detail}${metric.reason ? ` (${metric.reason})` : ""}`,
        style: "mono",
      });
    }
  }

  lines.push({ text: "Provenance & model", style: "h2" });
  lines.push({
    text: `Model: ${result.model_version} · checkpoint ${result.checkpoint_id ?? "—"}`,
    style: "mono",
  });
  lines.push({
    text: `Dataset: ${result.checkpoint_dataset_name ?? "—"}@${result.checkpoint_dataset_version ?? "—"}`,
    style: "mono",
  });
  lines.push({
    text: `Checkpoint SHA-256: ${result.checkpoint_sha256}`,
    style: "mono",
  });
  lines.push({
    text: `Fixture / synthetic checkpoint: ${result.is_fixture_checkpoint ? "yes" : "no"}`,
    style: "body",
  });
  lines.push({
    text: `Domain similarity calibrated: ${result.domain_similarity_calibrated ? "yes" : "no"}`,
    style: "body",
  });
  lines.push({
    text: `Scientific validation status: NOT_VALIDATED`,
    style: "badge",
  });
  if (settings) {
    lines.push({
      text: `Buffer ${settings.buffer_km} km · block size ${
        noteValue(notes, "block_size_deg") ??
        settings.block_size_deg ??
        settings.default_block_size_deg
      }°`,
      style: "muted",
    });
  }

  const limitations = [
    ...notes.filter((n) => n.startsWith("limitation=")).map((n) => n.slice(11)),
    ...(result.hazard_profiles ?? []).flatMap((p) => p.limitations ?? []),
  ].filter((v, i, all) => all.indexOf(v) === i);
  lines.push({ text: "Limitations", style: "h2" });
  if (limitations.length === 0) {
    lines.push({
      text: "Monte Carlo credible intervals are omitted when unavailable — zero-width bands are not shown as confidence.",
      style: "muted",
    });
  } else {
    for (const lim of limitations) {
      lines.push({ text: `• ${lim}`, style: "body" });
    }
  }
  lines.push({
    text: result.explanation || "",
    style: "muted",
  });

  return lines.filter((l) => l.text.trim().length > 0);
}

const STYLE: Record<
  ReportLine["style"],
  { font: string; fill: string; lineHeight: number }
> = {
  h1: { font: "700 28px Georgia, 'Times New Roman', serif", fill: "#1f2a24", lineHeight: 36 },
  h2: {
    font: "600 14px ui-sans-serif, system-ui, sans-serif",
    fill: "#3d6b4a",
    lineHeight: 28,
  },
  body: {
    font: "14px ui-sans-serif, system-ui, sans-serif",
    fill: "#1f2a24",
    lineHeight: 20,
  },
  mono: {
    font: "12px ui-monospace, Menlo, monospace",
    fill: "#1f2a24",
    lineHeight: 18,
  },
  muted: {
    font: "12px ui-sans-serif, system-ui, sans-serif",
    fill: "#5c6b5f",
    lineHeight: 18,
  },
  badge: {
    font: "600 11px ui-sans-serif, system-ui, sans-serif",
    fill: "#92400e",
    lineHeight: 20,
  },
};

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const out: string[] = [];
  let line = "";
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width <= maxWidth) {
      line = trial;
    } else {
      if (line) out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}

/** Render a high-resolution PNG blob from assessment report data. */
export async function renderAssessmentReportPngBlob(
  input: AssessmentReportPngInput,
): Promise<Blob> {
  const lines = buildAssessmentReportLines(input);
  const width = 1600;
  const margin = 56;
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) {
    throw new Error("Canvas 2D context unavailable for assessment report PNG.");
  }
  let height = margin * 2 + 40;
  for (const line of lines) {
    const st = STYLE[line.style];
    measure.font = st.font;
    const wrapped = wrapText(measure, line.text, width - margin * 2);
    height += wrapped.length * st.lineHeight;
    if (line.style === "h2") height += 10;
  }
  height = Math.max(height, 1200);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.ceil(height);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable for assessment report PNG.");
  }

  // Paper background
  ctx.fillStyle = "#f7f4ec";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#dfe8d8";
  ctx.fillRect(0, 0, 12, canvas.height);

  let y = margin;
  for (const line of lines) {
    const st = STYLE[line.style];
    if (line.style === "h2") {
      y += 10;
      ctx.strokeStyle = "#c9d4c0";
      ctx.beginPath();
      ctx.moveTo(margin, y - 6);
      ctx.lineTo(width - margin, y - 6);
      ctx.stroke();
    }
    ctx.font = st.font;
    ctx.fillStyle = st.fill;
    const wrapped = wrapText(ctx, line.text, width - margin * 2);
    for (const part of wrapped) {
      ctx.fillText(part, margin, y + st.lineHeight * 0.75);
      y += st.lineHeight;
    }
  }

  ctx.fillStyle = "#5c6b5f";
  ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText(
    "Generated from assessment API payload · not a dashboard screenshot · NOT_VALIDATED",
    margin,
    canvas.height - 24,
  );

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("Failed to encode assessment report PNG."));
        else resolve(blob);
      },
      "image/png",
      1,
    );
  });
}

export function downloadAssessmentReportPng(
  input: AssessmentReportPngInput,
  filenameBase?: string,
): Promise<void> {
  return renderAssessmentReportPngBlob(input).then((blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filenameBase || `ssri-assessment-${input.result.assessment_id}`}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });
}
