"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { MagneticProductEntry, TmiPreview } from "@/lib/geologicalApi";
import type { DirectionBin, LineamentFeature } from "@/lib/geologicalPresentation";
import { productDisplayTitle } from "@/lib/geologicalPresentation";
import { downloadComposedMap } from "@/lib/geophysicalMapExport";
import { GeologicalLineamentPanel } from "./GeologicalLineamentPanel";
import { GeologicalSurveyMap } from "./GeologicalSurveyMap";
import { GeologicalWgs84Map } from "./GeologicalWgs84Map";

type Props = {
  geoId: string;
  products: MagneticProductEntry[];
  activeOperation: string;
  onChangeOperation: (operation: string) => void;
  showLineaments: boolean;
  onToggleLineaments: (value: boolean) => void;
  lineamentFeatures: LineamentFeature[];
  selectedLineamentId: string | null;
  onSelectLineament: (id: string) => void;
  directionBins: DirectionBin[];
  lineamentCrs: string | null;
  tmiPreview: TmiPreview | null;
  griddingProvenance?: Record<string, unknown> | null;
  valueRangeLabel: string | null;
  datasetTitle?: string | null;
};

export function GeologicalExplorationWorkspace({
  geoId,
  products,
  activeOperation,
  onChangeOperation,
  showLineaments,
  onToggleLineaments,
  lineamentFeatures,
  selectedLineamentId,
  onSelectLineament,
  directionBins,
  lineamentCrs,
  tmiPreview,
  griddingProvenance = null,
  valueRangeLabel,
  datasetTitle,
}: Props) {
  const [focusToken, setFocusToken] = useState(0);
  const [focusMode, setFocusMode] = useState<"all" | "selected">("all");
  const [mapMode, setMapMode] = useState<"survey" | "wgs84">("survey");
  const [opacity, setOpacity] = useState(0.85);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const selected = useMemo(
    () =>
      lineamentFeatures.find((f) => f.id === selectedLineamentId) || null,
    [lineamentFeatures, selectedLineamentId],
  );

  useEffect(() => {
    if (!lineamentFeatures.length && !tmiPreview?.survey_local && !griddingProvenance) {
      return;
    }
    const timer = window.setTimeout(() => {
      setFocusMode("all");
      setFocusToken((n) => n + 1);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [lineamentFeatures.length, tmiPreview?.survey_local, griddingProvenance]);

  const handleSelect = (id: string) => {
    onSelectLineament(id);
    setFocusMode("selected");
    setFocusToken((n) => n + 1);
  };

  const handleZoomAll = () => {
    setFocusMode("all");
    setFocusToken((n) => n + 1);
  };

  const exportMap = (format: "png" | "jpeg") => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    downloadComposedMap(
      canvas,
      {
        title: datasetTitle || "Geophysical map",
        subtitle: productDisplayTitle({ operation: activeOperation }),
        crsLabel: lineamentCrs,
        valueRangeLabel,
        sourceLabel: `SSRI catalogue ${geoId}`,
        disclaimer:
          "Rendered map image — not a georeferenced GeoTIFF. Candidate lineaments are not confirmed faults. NOT_VALIDATED.",
      },
      format,
      `${geoId}-${activeOperation}-map`,
    );
  };

  return (
    <section
      className="grid gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(17rem,0.85fr)]"
      data-testid="geological-exploration-workspace"
      id="map-explorer"
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-meadow bg-chalk p-1 text-xs">
            <button
              type="button"
              className={
                mapMode === "survey"
                  ? "rounded-lg bg-moss px-3 py-1.5 text-chalk"
                  : "rounded-lg px-3 py-1.5 text-bark"
              }
              onClick={() => setMapMode("survey")}
            >
              Survey map
            </button>
            <button
              type="button"
              className={
                mapMode === "wgs84"
                  ? "rounded-lg bg-moss px-3 py-1.5 text-chalk"
                  : "rounded-lg px-3 py-1.5 text-bark"
              }
              onClick={() => setMapMode("wgs84")}
            >
              WGS84 basemap
            </button>
          </div>
          <label className="flex items-center gap-2 text-xs text-stone">
            Overlay opacity
            <input
              type="range"
              min={0.15}
              max={1}
              step={0.05}
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
              className="w-28"
              aria-label="Layer opacity"
            />
            <span>{Math.round(opacity * 100)}%</span>
          </label>
          {mapMode === "survey" && (
            <>
              <button
                type="button"
                className="rounded-lg border border-meadow px-3 py-1.5 text-xs text-bark"
                onClick={() => exportMap("png")}
              >
                Export PNG map
              </button>
              <button
                type="button"
                className="rounded-lg border border-meadow px-3 py-1.5 text-xs text-bark"
                onClick={() => exportMap("jpeg")}
              >
                Export JPEG map
              </button>
            </>
          )}
        </div>

        {mapMode === "wgs84" ? (
          <GeologicalWgs84Map
            geoId={geoId}
            operation={activeOperation}
            opacity={opacity}
          />
        ) : (
          <GeologicalSurveyMap
            geoId={geoId}
            products={products}
            activeOperation={activeOperation}
            onChangeOperation={onChangeOperation}
            showLineaments={showLineaments}
            onToggleLineaments={onToggleLineaments}
            lineamentFeatures={lineamentFeatures}
            selectedLineamentId={selectedLineamentId}
            onSelectLineament={handleSelect}
            lineamentCrs={lineamentCrs}
            tmiPreview={tmiPreview}
            griddingProvenance={griddingProvenance}
            valueRangeLabel={valueRangeLabel}
            focusToken={focusToken}
            focusMode={focusMode}
            rasterOpacity={opacity}
            onCanvasReady={(canvas) => {
              canvasRef.current = canvas;
            }}
          />
        )}
      </div>

      <GeologicalLineamentPanel
        features={lineamentFeatures}
        selected={selected}
        bins={directionBins}
        onSelect={handleSelect}
        onZoomAll={handleZoomAll}
        sourceLayerLabel="Edge strength (THG)"
      />
    </section>
  );
}
