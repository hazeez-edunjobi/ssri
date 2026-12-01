/**
 * Polar rose diagram geometry for undirected magnetic lineament azimuths (0–180°).
 */

export type RoseBin = {
  binStartDeg: number;
  binEndDeg: number;
  count: number;
};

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
