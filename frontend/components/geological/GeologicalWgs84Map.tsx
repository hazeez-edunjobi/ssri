"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  fetchGeologicalDerived,
  fetchGeologicalMapOverlay,
  type MapOverlayResponse,
} from "@/lib/geologicalApi";
import { productDisplayTitle } from "@/lib/geologicalPresentation";

type Props = {
  geoId: string;
  operation: string;
  opacity: number;
};

/**
 * WGS84 basemap + georeferenced product overlay using GeoTIFF-derived corners.
 * Candidate lineaments remain on the survey-CRS canvas (processing metres),
 * not plotted here without a verified transform.
 */
export function GeologicalWgs84Map({
  geoId,
  operation,
  opacity,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const opacityRef = useRef(opacity);
  const [overlay, setOverlay] = useState<MapOverlayResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    opacityRef.current = opacity;
  }, [opacity]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchGeologicalMapOverlay(geoId, operation)
        .then((body) => {
          if (!cancelled) setOverlay(body);
        })
        .catch((err: Error) => {
          if (!cancelled) setError(err.message);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [geoId, operation]);

  useEffect(() => {
    if (!hostRef.current || !overlay?.ok || !overlay.corners_wgs84 || !overlay.map_png) {
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    let map: import("maplibre-gl").Map | undefined;

    void (async () => {
      try {
        const blob = await fetchGeologicalDerived(geoId, overlay.map_png!);
        if (cancelled || !hostRef.current) return;
        objectUrl = URL.createObjectURL(blob);
        const imported = (await import("maplibre-gl")) as unknown as {
          default?: {
            Map: new (options: object) => import("maplibre-gl").Map;
            NavigationControl: new () => unknown;
          };
          Map: new (options: object) => import("maplibre-gl").Map;
          NavigationControl: new () => unknown;
        };
        if (cancelled || !hostRef.current) return;
        const maplibregl = imported.default ?? imported;
        const bounds = overlay.bounds_wgs84;
        const centerLon =
          bounds && bounds.length >= 4 ? (bounds[0] + bounds[2]) / 2 : 3.35;
        const centerLat =
          bounds && bounds.length >= 4 ? (bounds[1] + bounds[3]) / 2 : 7.15;
        map = new maplibregl.Map({
          container: hostRef.current,
          style: "https://demotiles.maplibre.org/style.json",
          center: [centerLon, centerLat],
          zoom: 8,
        });
        mapRef.current = map;
        map.addControl(new maplibregl.NavigationControl() as never, "top-right");
        map.on("load", () => {
          if (!map || !overlay.corners_wgs84 || !objectUrl) return;
          map.addSource("geo-overlay", {
            type: "image",
            url: objectUrl,
            coordinates: overlay.corners_wgs84,
          });
          map.addLayer({
            id: "geo-overlay-layer",
            type: "raster",
            source: "geo-overlay",
            paint: { "raster-opacity": opacityRef.current },
          });
          if (bounds && bounds.length >= 4) {
            const [w, s, e, n] = bounds;
            map.fitBounds(
              [
                [w, s],
                [e, n],
              ],
              { padding: 40, maxZoom: 12 },
            );
          }
        });
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load WGS84 overlay");
        }
      }
    })();

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [geoId, overlay]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getLayer("geo-overlay-layer")) return;
    map.setPaintProperty("geo-overlay-layer", "raster-opacity", opacity);
  }, [opacity]);

  if (error) {
    return (
      <div className="flex h-[min(70vh,36rem)] items-center justify-center rounded-2xl border border-meadow bg-mist px-4 text-center text-sm text-stone">
        {error}
      </div>
    );
  }

  if (!overlay) {
    return (
      <div
        className="h-[min(70vh,36rem)] animate-pulse rounded-2xl border border-meadow bg-meadow/30"
        aria-hidden
      />
    );
  }

  if (!overlay.ok) {
    return (
      <div className="flex h-[min(70vh,36rem)] flex-col items-center justify-center gap-2 rounded-2xl border border-meadow bg-mist px-6 text-center text-sm text-stone">
        <p>{overlay.error || "WGS84 overlay unavailable for this product."}</p>
        <p className="text-xs">
          Use the survey-coordinate explorer below.{" "}
          {productDisplayTitle({ operation })} GeoTIFF may still be downloadable.
        </p>
      </div>
    );
  }

  return (
    <div className="relative">
      <div
        ref={hostRef}
        className="h-[min(70vh,36rem)] w-full overflow-hidden rounded-2xl border border-meadow"
        data-testid="geological-wgs84-map"
      />
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg border border-meadow/80 bg-chalk/95 px-3 py-2 text-[10px] text-stone shadow-soft">
        <p className="font-medium text-bark">
          {productDisplayTitle({ operation })} · WGS84 basemap overlay
        </p>
        <p>
          {overlay.source_crs || "source CRS unknown"}
          {overlay.statistics && typeof overlay.statistics.min === "number"
            ? ` · ${Number(overlay.statistics.min).toFixed(0)}–${Number(overlay.statistics.max).toFixed(0)} ${overlay.units || ""}`
            : ""}
        </p>
        <p>Image placed by GeoTIFF corners — PNG is not itself a GeoTIFF.</p>
        <p>Use survey map for candidate lineaments in processing coordinates.</p>
      </div>
    </div>
  );
}
