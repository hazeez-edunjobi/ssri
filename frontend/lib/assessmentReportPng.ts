/**
 * Publication-style assessment PNG — composed from the assessment payload,
 * not a dashboard screenshot. Scores remain relative susceptibility rankings.
 */

import type { AssessResponse, ShellSettings } from "./api";
import {
  formatGradientChannelSalience,
  formatRelativeSusceptibilityScore,
  formatUncertaintyAvailability,
  isUnsupportedRiskClassLabel,
  presentAssessmentExplanation,
} from "./assessmentPresentation.ts";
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
  /** Optional AOI map image (data URL or already-loaded ImageBitmap/HTMLImageElement). */
  aoiMapImage?: CanvasImageSource | null;
};

export type ReportBlock =
  | { kind: "title"; text: string }
  | { kind: "badge"; text: string }
  | { kind: "section"; text: string }
  | { kind: "body"; text: string }
  | { kind: "mono"; text: string }
  | { kind: "muted"; text: string }
  | { kind: "scoreRow"; hazards: Array<{ name: string; scoreText: string; drivers: string }> }
  | { kind: "spacer"; px: number }
  | { kind: "mapSlot" };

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

/** Detect synthetic training corpus from dataset name without treating it as an E2E fixture. */
export function describeCheckpointProvenance(result: AssessResponse): {
  checkpointId: string;
  fixtureE2e: boolean;
  syntheticCorpus: boolean;
  corpusLabel: string;
} {
  const name = String(result.checkpoint_dataset_name || "");
  const syntheticCorpus = /synthetic/i.test(name);
  const fixtureE2e = Boolean(result.is_fixture_checkpoint);
  const fromNotes = (() => {
    const notes = result.notes ?? [];
    const hit = notes.find((n) => n.startsWith("checkpoint_id="));
    return hit ? hit.slice("checkpoint_id=".length).trim() : "";
  })();
  const checkpointId =
    (result.checkpoint_id && String(result.checkpoint_id).trim()) ||
    fromNotes ||
    (result.model_version && String(result.model_version).trim()) ||
    "not reported by API";
  const corpusLabel = name
    ? `${name}@${result.checkpoint_dataset_version || "—"}`
    : "not reported by API";
  return { checkpointId, fixtureE2e, syntheticCorpus, corpusLabel };
}

/** Structured report content for tests and canvas rendering. */
export function buildAssessmentReportBlocks(
  input: AssessmentReportPngInput,
): ReportBlock[] {
  const { result, locationLabel, point, projectedPoint, settings, presentationDemo } =
    input;
  const generatedAt = (input.generatedAt ?? new Date()).toISOString();
  const notes = result.notes ?? [];
  const prov = describeCheckpointProvenance(result);
  const blocks: ReportBlock[] = [];

  blocks.push({ kind: "title", text: "SSRI Assessment Report" });
  blocks.push({
    kind: "badge",
    text: "NOT_VALIDATED — relative susceptibility rankings, not calibrated hazard probabilities",
  });
  if (presentationDemo) {
    blocks.push({
      kind: "muted",
      text: "Demonstration scenario — not live field verification.",
    });
  }
  blocks.push({
    kind: "mono",
    text: `Assessment ID: ${result.assessment_id}`,
  });
  blocks.push({
    kind: "mono",
    text: `Generated: ${generatedAt}  ·  Request: ${result.request_id || "—"}`,
  });
  blocks.push({ kind: "spacer", px: 8 });

  blocks.push({ kind: "section", text: "1. Location" });
  blocks.push({
    kind: "body",
    text: `AOI: ${locationLabel ?? "not provided"}`,
  });
  blocks.push({
    kind: "mono",
    text: point
      ? `WGS84: ${point.latitude.toFixed(6)}°N, ${point.longitude.toFixed(6)}°E`
      : "WGS84: not provided",
  });
  blocks.push({
    kind: "mono",
    text: `CRS: ${
      noteValue(notes, "assess_crs") ?? result.spatial_output_crs ?? "not reported"
    }`,
  });
  if (projectedPoint) {
    blocks.push({
      kind: "mono",
      text: `Projected (${projectedPoint.crs}): x=${projectedPoint.x.toFixed(3)}, y=${projectedPoint.y.toFixed(3)}`,
    });
  }
  if (settings) {
    blocks.push({
      kind: "muted",
      text: `Acquisition buffer ${settings.buffer_km} km`,
    });
  }
  if (input.aoiMapImage) {
    blocks.push({ kind: "mapSlot" });
    blocks.push({
      kind: "muted",
      text: "AOI map inset from the assessment session (illustrative; not a georeferenced export).",
    });
  }
  blocks.push({ kind: "spacer", px: 10 });

  blocks.push({ kind: "section", text: "2. Susceptibility scores" });
  blocks.push({
    kind: "muted",
    text: "Values are relative susceptibility rankings on a 0–100 display scale. They are not calibrated probabilities or validated low/moderate/high hazard categories.",
  });
  const hazards = (result.hazard_profiles ?? []).map((profile) => {
    const allowed = isScoreAllowed(profile);
    const score = scoreOf(profile);
    const formatted = formatRelativeSusceptibilityScore(score);
    const scoreText =
      allowed && formatted != null ? `${formatted} ranking` : "withheld";
    // Never surface confidence_tier as a risk class on the report.
    if (isUnsupportedRiskClassLabel(profile.confidence_tier)) {
      /* intentionally omitted from client report */
    }
    const salience = formatGradientChannelSalience(profile);
    return {
      name: profile.hazard_type,
      scoreText,
      drivers: salience ? salience.channels : "not reported",
    };
  });
  blocks.push({ kind: "scoreRow", hazards });
  blocks.push({ kind: "spacer", px: 6 });
  blocks.push({ kind: "section", text: "3. Input-channel gradient salience" });
  blocks.push({
    kind: "muted",
    text: "Channels ranked by input-gradient magnitude are a heuristic software metric. They are not validated feature importance, causal drivers, or per-hazard proof of contribution.",
  });
  for (const h of hazards) {
    blocks.push({
      kind: "body",
      text: `${h.name}: ${h.drivers}`,
    });
  }
  const uncertaintyLine = formatUncertaintyAvailability(result.hazard_profiles ?? []);
  if (uncertaintyLine) {
    blocks.push({ kind: "muted", text: uncertaintyLine });
  }
  blocks.push({ kind: "spacer", px: 8 });

  blocks.push({ kind: "section", text: "4. Geological context" });
  const geoLines = geologicalContextLines(result.conditioning_features);
  if (!geoLines.length) {
    blocks.push({
      kind: "muted",
      text: "No intersecting geological catalogue context for this location.",
    });
  } else {
    for (const line of geoLines) {
      blocks.push({ kind: "body", text: line });
    }
  }
  const groups = buildConditioningGroups(result.conditioning_features);
  for (const group of groups) {
    blocks.push({ kind: "body", text: group.title });
    for (const metric of group.metrics) {
      const detail =
        metric.status === "available"
          ? `${metric.valueText}${metric.unit ? ` ${metric.unit}` : ""}`
          : metric.reason
            ? `${metric.valueText} — ${metric.reason}`
            : `${metric.valueText} (${metric.status})`;
      blocks.push({
        kind: "mono",
        text: `${metric.label}: ${detail}`,
      });
      if (metric.status === "available" && metric.valueText === "0") {
        blocks.push({
          kind: "muted",
          text: "Zero is a measured local value (empty neighbourhood), not a substitute for missing catalogue data.",
        });
      }
    }
  }
  blocks.push({ kind: "spacer", px: 8 });

  blocks.push({ kind: "section", text: "5. Model provenance" });
  blocks.push({ kind: "mono", text: `Checkpoint: ${prov.checkpointId}` });
  blocks.push({
    kind: "mono",
    text: `Model: ${result.model_version || "—"}`,
  });
  blocks.push({
    kind: "mono",
    text: `Training corpus: ${prov.corpusLabel}`,
  });
  if (prov.syntheticCorpus) {
    blocks.push({
      kind: "body",
      text: "Training corpus is synthetic (rehearsal / synthetic dataset name).",
    });
  }
  if (prov.fixtureE2e) {
    blocks.push({
      kind: "body",
      text: "Demonstration checkpoint used for pipeline verification only.",
    });
  }
  blocks.push({
    kind: "mono",
    text: `Checkpoint SHA-256: ${result.checkpoint_sha256 || "not reported"}`,
  });
  blocks.push({
    kind: "body",
    text: `Domain similarity calibrated: ${result.domain_similarity_calibrated ? "yes" : "no"}`,
  });
  blocks.push({ kind: "spacer", px: 8 });

  blocks.push({ kind: "section", text: "6. Methodology and limitations" });
  blocks.push({
    kind: "body",
    text: "Assessment uses a 13-channel feature stack. Geological catalogue overlays (lineaments, overburden, magnetic interpretation) are supporting analytics and are not injected into scores unless already present in the assessed stack.",
  });
  blocks.push({
    kind: "muted",
    text: "Scores are tile spatial-mean rankings from the acquisition window. Nearby locations with similar windows can yield similar scores. Credible intervals are shown only when the checkpoint supports them.",
  });
  const limitations = [
    ...notes.filter((n) => n.startsWith("limitation=")).map((n) => n.slice(11)),
    ...(result.hazard_profiles ?? []).flatMap((p) => p.limitations ?? []),
  ].filter((v, i, all) => all.indexOf(v) === i);
  if (limitations.length) {
    for (const lim of limitations) {
      blocks.push({ kind: "body", text: `• ${lim}` });
    }
  }
  const explanation = presentAssessmentExplanation(result.explanation);
  // Avoid repeating the header NOT_VALIDATED disclosure in free-text explanation.
  if (
    explanation &&
    !/not_validated/i.test(explanation) &&
    !/relative susceptibility rankings only/i.test(explanation)
  ) {
    blocks.push({ kind: "muted", text: explanation });
  }

  return blocks;
}

/** @deprecated Prefer buildAssessmentReportBlocks; kept for older tests. */
export function buildAssessmentReportLines(
  input: AssessmentReportPngInput,
): Array<{ text: string; style: string }> {
  return buildAssessmentReportBlocks(input).flatMap((block) => {
    if (block.kind === "scoreRow") {
      return block.hazards.map((h) => ({
        text: `${h.name}: ${h.scoreText}`,
        style: "body",
      }));
    }
    if (block.kind === "spacer" || block.kind === "mapSlot") return [];
    return [{ text: block.text, style: block.kind }];
  });
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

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
    if (ctx.measureText(trial).width <= maxWidth) line = trial;
    else {
      if (line) out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}

const COLORS = {
  paper: "#f4f1ea",
  ink: "#1c241f",
  moss: "#2f5d45",
  stone: "#5a675e",
  rule: "#c5d0c2",
  card: "#ffffff",
  badgeBg: "#fff7ed",
  badgeInk: "#9a3412",
  accent: "#3d6b4a",
};

export async function renderAssessmentReportPngBlob(
  input: AssessmentReportPngInput,
): Promise<Blob> {
  const blocks = buildAssessmentReportBlocks(input);
  const width = 1400;
  const marginX = 64;
  const contentW = width - marginX * 2;
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) throw new Error("Canvas 2D unavailable");

  const fontFor = (kind: ReportBlock["kind"]): { font: string; lh: number } => {
    switch (kind) {
      case "title":
        return { font: "700 40px Georgia, 'Times New Roman', serif", lh: 48 };
      case "section":
        return { font: "700 20px Georgia, 'Times New Roman', serif", lh: 30 };
      case "badge":
        return { font: "600 15px ui-sans-serif, system-ui, sans-serif", lh: 24 };
      case "mono":
        return { font: "15px ui-monospace, Menlo, Consolas, monospace", lh: 24 };
      case "muted":
        return { font: "15px ui-sans-serif, system-ui, sans-serif", lh: 24 };
      case "body":
      default:
        return { font: "17px ui-sans-serif, system-ui, sans-serif", lh: 26 };
    }
  };

  let height = 72;
  for (const block of blocks) {
    if (block.kind === "spacer") {
      height += block.px;
      continue;
    }
    if (block.kind === "mapSlot") {
      height += 280;
      continue;
    }
    if (block.kind === "scoreRow") {
      height += 120;
      continue;
    }
    if (block.kind === "section") height += 18;
    const { font, lh } = fontFor(block.kind);
    measure.font = font;
    const wrapped = wrapText(measure, block.text, contentW);
    height += wrapped.length * lh + 6;
  }
  height += 80;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.ceil(height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable");

  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = COLORS.moss;
  ctx.fillRect(0, 0, 18, canvas.height);

  let y = 56;
  for (const block of blocks) {
    if (block.kind === "spacer") {
      y += block.px;
      continue;
    }
    if (block.kind === "mapSlot") {
      const mapH = 240;
      const mapW = Math.min(contentW, 720);
      ctx.fillStyle = COLORS.card;
      ctx.strokeStyle = COLORS.rule;
      ctx.lineWidth = 1;
      ctx.fillRect(marginX, y, mapW, mapH);
      ctx.strokeRect(marginX, y, mapW, mapH);
      if (input.aoiMapImage) {
        try {
          ctx.drawImage(input.aoiMapImage, marginX + 4, y + 4, mapW - 8, mapH - 8);
        } catch {
          ctx.fillStyle = COLORS.stone;
          ctx.font = "15px ui-sans-serif, system-ui, sans-serif";
          ctx.fillText("AOI map could not be drawn.", marginX + 16, y + 32);
        }
      }
      y += mapH + 16;
      continue;
    }
    if (block.kind === "scoreRow") {
      const n = Math.max(1, block.hazards.length);
      const gap = 16;
      const cardW = (contentW - gap * (n - 1)) / n;
      const cardH = 96;
      block.hazards.forEach((h, i) => {
        const x = marginX + i * (cardW + gap);
        ctx.fillStyle = COLORS.card;
        ctx.strokeStyle = COLORS.rule;
        ctx.lineWidth = 1.5;
        roundRectPath(ctx, x, y, cardW, cardH, 12);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = COLORS.moss;
        ctx.font = "600 14px ui-sans-serif, system-ui, sans-serif";
        ctx.fillText(h.name.toUpperCase(), x + 16, y + 28);
        ctx.fillStyle = COLORS.ink;
        ctx.font = "700 28px Georgia, 'Times New Roman', serif";
        ctx.fillText(h.scoreText, x + 16, y + 64);
      });
      y += cardH + 18;
      continue;
    }

    if (block.kind === "section") {
      y += 10;
      ctx.strokeStyle = COLORS.rule;
      ctx.beginPath();
      ctx.moveTo(marginX, y - 8);
      ctx.lineTo(width - marginX, y - 8);
      ctx.stroke();
      ctx.fillStyle = COLORS.moss;
    } else if (block.kind === "badge") {
      const { font, lh } = fontFor(block.kind);
      ctx.font = font;
      const wrapped = wrapText(ctx, block.text, contentW - 24);
      const boxH = wrapped.length * lh + 16;
      ctx.fillStyle = COLORS.badgeBg;
      ctx.strokeStyle = "#fdba74";
      ctx.lineWidth = 1;
      roundRectPath(ctx, marginX, y - 4, contentW, boxH, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = COLORS.badgeInk;
      let ty = y + 14;
      for (const part of wrapped) {
        ctx.fillText(part, marginX + 12, ty);
        ty += lh;
      }
      y += boxH + 10;
      continue;
    } else if (block.kind === "title") {
      ctx.fillStyle = COLORS.ink;
    } else if (block.kind === "muted") {
      ctx.fillStyle = COLORS.stone;
    } else {
      ctx.fillStyle = COLORS.ink;
    }

    const { font, lh } = fontFor(block.kind);
    ctx.font = font;
    const wrapped = wrapText(ctx, block.text, contentW);
    for (const part of wrapped) {
      ctx.fillText(part, marginX, y + lh * 0.8);
      y += lh;
    }
    y += 6;
  }

  ctx.fillStyle = COLORS.stone;
  ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText(
    "Composed from the assessment payload · not a dashboard screenshot",
    marginX,
    canvas.height - 28,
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
