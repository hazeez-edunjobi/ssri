/**
 * Polar rose diagram geometry for undirected magnetic lineament azimuths (0–180°).
 */

export type RoseBin = {
  binStartDeg: number;
  binEndDeg: number;
  count: number;
};

/** Undirected sector label from a circular-mean azimuth (0–180°). */
export function orientationSectorLabel(circularMeanDeg: number): string {
  const mean = ((circularMeanDeg % 180) + 180) % 180;
  const sectors: Array<[number, string]> = [
    [0, "N–S"],
    [45, "NE–SW"],
    [90, "E–W"],
    [135, "NW–SE"],
    [180, "N–S"],
  ];
  let best = "N–S";
  let bestDist = 180;
  for (const [centre, label] of sectors) {
    const d = Math.min(Math.abs(mean - centre), 180 - Math.abs(mean - centre));
    if (d < bestDist) {
      bestDist = d;
      best = label;
    }
  }
  return best;
}

/** Human-readable orientation from measured azimuths — never a hardcoded publication theme. */
export function describeOrientationFromAzimuths(azimuths: number[]): string | null {
  const valid = azimuths.filter((a) => Number.isFinite(a));
  if (!valid.length) return null;
  const doubled = valid.map((a) => (((a % 180) + 180) % 180) * 2 * (Math.PI / 180));
  const sinMean = doubled.reduce((s, x) => s + Math.sin(x), 0) / doubled.length;
  const cosMean = doubled.reduce((s, x) => s + Math.cos(x), 0) / doubled.length;
  let mean = (0.5 * Math.atan2(sinMean, cosMean) * 180) / Math.PI;
  mean = ((mean % 180) + 180) % 180;
  const bins = roseBinsFromAzimuths(valid, 15);
  const dominant = bins.reduce((a, b) => (b.count > a.count ? b : a), bins[0]);
  const sector = orientationSectorLabel(mean);
  return (
    `Candidate magnetic lineaments trend ≈ ${sector} ` +
    `(circular mean ${mean.toFixed(0)}°) dominant rose bin ` +
    `${dominant.binStartDeg}–${dominant.binEndDeg}° n=${valid.length}`
  );
}

export function roseBinsFromAzimuths(
  azimuths: number[],
  binWidthDeg = 15,
): RoseBin[] {
  const width = Math.max(1, binWidthDeg);
  const nBins = Math.floor(180 / width);
  const bins: RoseBin[] = Array.from({ length: nBins }, (_, i) => ({
    binStartDeg: i * width,
    binEndDeg: (i + 1) * width,
    count: 0,
  }));
  for (const raw of azimuths) {
    if (!Number.isFinite(raw)) continue;
    const a = ((raw % 180) + 180) % 180;
    const idx = Math.min(nBins - 1, Math.floor(a / width));
    bins[idx].count += 1;
  }
  return bins;
}

export type RosePetal = {
  path: string;
  count: number;
  label: string;
};

/** Build SVG path petals mirrored across the origin for undirected azimuths. */
export function buildRosePetals(
  bins: RoseBin[],
  options?: { radius?: number; cx?: number; cy?: number },
): { petals: RosePetal[]; maxCount: number } {
  const radius = options?.radius ?? 80;
  const cx = options?.cx ?? 100;
  const cy = options?.cy ?? 100;
  const maxCount = Math.max(1, ...bins.map((b) => b.count));
  const petals: RosePetal[] = [];
  for (const bin of bins) {
    if (bin.count <= 0) continue;
    const r = (bin.count / maxCount) * radius;
    const a0 = (bin.binStartDeg * Math.PI) / 180;
    const a1 = (bin.binEndDeg * Math.PI) / 180;
    // Two opposite wedges (undirected)
    for (const offset of [0, Math.PI]) {
      const x0 = cx + r * Math.sin(a0 + offset);
      const y0 = cy - r * Math.cos(a0 + offset);
      const x1 = cx + r * Math.sin(a1 + offset);
      const y1 = cy - r * Math.cos(a1 + offset);
      petals.push({
        path: `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1} Z`,
        count: bin.count,
        label: `${bin.binStartDeg}–${bin.binEndDeg}°`,
      });
    }
  }
  return { petals, maxCount };
}
