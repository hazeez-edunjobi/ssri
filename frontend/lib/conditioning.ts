/**
 * Presentation helpers for assess conditioning_features (overburden / lineaments).
 * Never invents measurements or treats missing/NoData as zero.
 */

export type ConditioningLayer = {
  status: "available" | "nodata" | "unavailable" | string;
  value: number | null;
  unit?: string;
  reason?: string | null;
  /** Explicit: catalogue overlays must not claim Stage 2.5 v1 inference use. */
  used_in_inference?: boolean | null;
  source?: string | null;
  /** Catalogue dataset id when the sample came from an activated dataset. */
  source_geo_id?: string | null;
  /** Density neighbourhood window (metres) used for local lineament density. */
  neighbourhood_window_m?: number | null;
};

export type GeologicalContextItem = {
  geo_id?: string;
  display_name?: string;
  kind?: string;
  structural_orientation_theme?: string | null;
  published_interpretation_themes?: string[];
  scientific_validation_status?: string;
  not_overburden_thickness?: boolean;
  not_confirmed_faults_or_fractures?: boolean;
  not_hazard_labels?: boolean;
  source?: string;
};

export type ConditioningFeatures = {
  schema_channel_count?: number | null;
  sample_policy?: string;
  sample_row?: number;
  sample_col?: number;
  notes?: string[];
  layers?: Record<string, ConditioningLayer>;
  geological_context?: GeologicalContextItem[];
  catalogue_overlay?: {
    queried?: boolean;
    used_in_inference?: boolean;
    notes?: string[];
    geological_context?: GeologicalContextItem[];
  } | null;
} | null | undefined;

export type ConditioningMetricView = {
  key: string;
  label: string;
  status: string;
  valueText: string;
  /** Client-facing primary value (e.g. distance as approximately X.XX km), when different. */
  primaryValueText: string | null;
  /** Exact source measurement preserved for technical details (e.g. "6,337.176 m"). */
  exactValueText: string | null;
  unit: string | null;
  reason: string | null;
  /** Static "What this means" educational copy for this indicator, when known. */
  whatThisMeans: string | null;
  /** Where this sample came from (catalogue dataset, feature stack, …). */
  provenance: string | null;
  /** Exact density neighbourhood definition when reported by the API. */
  neighbourhood: string | null;
  /** Whether SSRI can carry this channel in schema v2 stacks. */
  supportedInProduct: boolean;
  /** Whether this sample cell has a finite measurement. */
  availableAtLocation: boolean;
  /** Whether this channel was present and usable in the assessed stack (inference input). */
  usedInThisAssessment: boolean;
  usageNote: string;
};

export type ConditioningGroupView = {
  id: "overburden" | "lineaments";
  title: string;
  subtitle: string;
  metrics: ConditioningMetricView[];
};

const LAYER_META: Record<
  string,
  { group: "overburden" | "lineaments"; label: string; defaultUnit: string }
> = {
  overburden_thickness: {
    group: "overburden",
    label: "Thickness",
    defaultUnit: "m (thickness; not depth-to-interface)",
  },
  lineament_density: {
    group: "lineaments",
    label: "Density",
    defaultUnit: "derived density (training units)",
  },
  lineament_distance: {
    group: "lineaments",
    label: "Distance to nearest lineament",
    defaultUnit: "m (distance to nearest lineament segment)",
  },
};

const EXPECTED_KEYS = [
  "overburden_thickness",
  "lineament_density",
  "lineament_distance",
] as const;

export const OVERBURDEN_WHAT_THIS_MEANS =
  "Overburden is the thickness of soil, sediment, weathered material, or other unconsolidated material above underlying bedrock. It is commonly measured in metres and helps describe the depth to competent rock.";

export const OVERBURDEN_UNAVAILABLE_EXPLANATION =
  "No independent overburden-thickness dataset currently covers this location. Magnetic intensity measurements cannot be substituted for overburden thickness.";

export const LINEAMENT_DENSITY_WHAT_THIS_MEANS =
  "Lineament density describes the amount of mapped linear geological features within a defined area. It can help researchers examine the spatial concentration of interpreted structural trends.";

export const LINEAMENT_DENSITY_ZERO_EXPLANATION =
  "No candidate lineament length was detected inside the defined local search window. This is a measured local result and does not mean the wider survey contains no geological structures.";

export const LINEAMENT_DISTANCE_WHAT_THIS_MEANS =
  "This measures the distance between the selected location and the nearest mapped candidate magnetic lineament. Researchers can use it to investigate spatial relationships between interpreted geological structures and an area of interest. Candidate magnetic lineaments are interpretations, not confirmed faults or fractures.";

/**
 * Static educational copy for one conditioning indicator. The text explains
 * the indicator in general terms only — it never changes the measured value,
 * converts missing data to zero, or confirms a geological mechanism.
 */
function whatThisMeansFor(key: string, layer: ConditioningLayer): string | null {
  if (key === "overburden_thickness") {
    return layer.status === "available"
      ? OVERBURDEN_WHAT_THIS_MEANS
      : `${OVERBURDEN_WHAT_THIS_MEANS} ${OVERBURDEN_UNAVAILABLE_EXPLANATION}`;
  }
  if (key === "lineament_density") {
    const measuredZero =
      layer.status === "available" &&
      layer.value != null &&
      Number.isFinite(layer.value) &&
      layer.value === 0;
    return measuredZero
      ? `${LINEAMENT_DENSITY_WHAT_THIS_MEANS} ${LINEAMENT_DENSITY_ZERO_EXPLANATION}`
      : LINEAMENT_DENSITY_WHAT_THIS_MEANS;
  }
  if (key === "lineament_distance") {
    return LINEAMENT_DISTANCE_WHAT_THIS_MEANS;
  }
  return null;
}

function formatValue(layer: ConditioningLayer): string {
  if (layer.status === "available" && layer.value != null && Number.isFinite(layer.value)) {
    return Number.isInteger(layer.value)
      ? String(layer.value)
      : layer.value.toFixed(3);
  }
  if (layer.status === "nodata") {
    return "NoData (not treated as zero)";
  }
  if (layer.status === "unavailable") {
    return "Unavailable";
  }
  return layer.status || "Unknown";
}

function absentLayer(key: (typeof EXPECTED_KEYS)[number], reason: string): ConditioningLayer {
  return {
    status: "unavailable",
    value: null,
    unit: LAYER_META[key].defaultUnit,
    reason,
  };
}

/**
 * Build always-visible Overburden + Lineaments groups for the assess UI.
 * When the API omits conditioning_features, surfaces honest "not reported" states.
 */
export function buildConditioningGroups(
  conditioning: ConditioningFeatures,
): ConditioningGroupView[] {
  const layers = conditioning?.layers ?? {};
  const apiReported = Boolean(conditioning?.layers);

  const resolved: Record<string, ConditioningLayer> = {};
  for (const key of EXPECTED_KEYS) {
    const fromApi = layers[key];
    if (fromApi) {
      resolved[key] = fromApi;
    } else if (apiReported) {
      resolved[key] = absentLayer(
        key,
        "This layer was not included in the assessment conditioning payload.",
      );
    } else {
      resolved[key] = absentLayer(
        key,
        "The assessment API did not return conditioning_features. Re-run against an API that includes this field, or inspect the raw response.",
      );
    }
  }

  // Include any unexpected conditioning keys under the closest group.
  for (const [key, layer] of Object.entries(layers)) {
    if (key in resolved) continue;
    resolved[key] = layer;
  }

  const toMetric = (key: string, layer: ConditioningLayer): ConditioningMetricView => {
    const meta = LAYER_META[key];
    const availableAtLocation =
      layer.status === "available" && layer.value != null && Number.isFinite(layer.value);
    const usedInThisAssessment =
      layer.used_in_inference === true
        ? true
        : layer.used_in_inference === false
          ? false
          : availableAtLocation && layer.source !== "geological_catalogue";
    let usageNote: string;
    if (layer.used_in_inference === false || layer.source === "geological_catalogue") {
      usageNote =
        "Shown for geological context only — not used as an input to this assessment score.";
    } else if (usedInThisAssessment) {
      usageNote = "Included in the feature stack for this assessment.";
    } else if (layer.status === "nodata") {
      usageNote =
        "NoData at this cell — not treated as zero and not used as a measurement.";
    } else {
      usageNote = "Not available in the feature stack used for this assessment.";
    }
    const provenance =
      layer.source === "geological_catalogue"
        ? `Activated geological catalogue${layer.source_geo_id ? ` (${layer.source_geo_id})` : ""}`
        : layer.source
          ? String(layer.source)
          : usedInThisAssessment
            ? "Model input feature stack"
            : null;
    // Distance reads more easily in kilometres for clients; the exact
    // source measurement in metres is preserved alongside it, unaltered.
    let primaryValueText: string | null = null;
    let exactValueText: string | null = null;
    if (
      key === "lineament_distance" &&
      layer.status === "available" &&
      layer.value != null &&
      Number.isFinite(layer.value)
    ) {
      const metres = layer.value;
      primaryValueText = `approximately ${(metres / 1000).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })} km`;
      exactValueText = `${metres.toLocaleString("en-US", {
        minimumFractionDigits: Number.isInteger(metres) ? 0 : 3,
        maximumFractionDigits: 3,
      })} m`;
    }
    const neighbourhood =
      typeof layer.neighbourhood_window_m === "number" &&
      Number.isFinite(layer.neighbourhood_window_m)
        ? `${layer.neighbourhood_window_m} m × ${layer.neighbourhood_window_m} m window centred on the AOI`
        : null;
    return {
      key,
      label: meta?.label ?? key,
      status: layer.status,
      whatThisMeans: whatThisMeansFor(key, layer),
      provenance,
      neighbourhood,
      valueText: formatValue(layer),
      primaryValueText,
      exactValueText,
      unit:
        layer.status === "available"
          ? layer.unit ?? meta?.defaultUnit ?? null
          : layer.unit ?? meta?.defaultUnit ?? null,
      reason: layer.reason ?? null,
      supportedInProduct: Boolean(meta) || key.includes("overburden") || key.includes("lineament"),
      availableAtLocation,
      usedInThisAssessment,
      usageNote,
    };
  };

  const overburdenKeys = Object.keys(resolved).filter(
    (k) => LAYER_META[k]?.group === "overburden" || k.includes("overburden"),
  );
  const lineamentKeys = Object.keys(resolved).filter(
    (k) => LAYER_META[k]?.group === "lineaments" || k.includes("lineament"),
  );

  return [
    {
      id: "overburden",
      title: "Overburden thickness",
      subtitle:
        "Shown only when independent thickness data are available. Missing values are never displayed as zero.",
      metrics: overburdenKeys.map((k) => toMetric(k, resolved[k])),
    },
    {
      id: "lineaments",
      title: "Lineaments",
      subtitle:
        "Local density and distance at the assessment location. Catalogue-wide lineament counts may differ.",
      metrics: lineamentKeys.map((k) => toMetric(k, resolved[k])),
    },
  ];
}

export function conditioningSampleCaption(
  conditioning: ConditioningFeatures,
): string | null {
  if (!conditioning) return null;
  const parts: string[] = [];
  if (conditioning.sample_policy) {
    parts.push(`Sample: ${conditioning.sample_policy}`);
  }
  if (
    conditioning.sample_row != null &&
    conditioning.sample_col != null &&
    Number.isFinite(conditioning.sample_row) &&
    Number.isFinite(conditioning.sample_col)
  ) {
    parts.push(`cell r${conditioning.sample_row} c${conditioning.sample_col}`);
  }
  if (conditioning.schema_channel_count != null) {
    parts.push(`${conditioning.schema_channel_count} channels in stack`);
  }
  return parts.length ? parts.join(" · ") : null;
}

/** Publication-guided magnetic / TMI geological context (not hazard labels). */
export function geologicalContextLines(
  conditioning: ConditioningFeatures,
): string[] {
  const items =
    conditioning?.geological_context ||
    conditioning?.catalogue_overlay?.geological_context ||
    [];
  const lines: string[] = [];
  for (const item of items) {
    const name = item.display_name || item.geo_id || "catalogue dataset";
    if (item.structural_orientation_theme) {
      lines.push(
        `${name}: ${item.structural_orientation_theme} (candidate structures — not confirmed faults).`,
      );
    }
    for (const theme of item.published_interpretation_themes || []) {
      if (theme === item.structural_orientation_theme) continue;
      lines.push(`${name}: ${theme}`);
    }
  }
  return lines;
}

export type GeologicalContextExplanation = {
  term: string;
  explanation: string;
};

/**
 * Static explanations for the terms used in the geological context section.
 * Only terms that actually appear in the rendered context lines are returned,
 * so the explanations track the data shown and never alter it.
 */
export const GEOLOGICAL_CONTEXT_EXPLANATIONS: GeologicalContextExplanation[] = [
  {
    term: "Candidate magnetic lineaments",
    explanation:
      "elongated patterns interpreted from magnetic data that may indicate geological structures. They require geological or field verification before being identified as faults or fractures.",
  },
  {
    term: "Circular mean orientation",
    explanation:
      "the average directional orientation of the extracted lineaments, calculated using circular statistics. It describes a predominant trend, not proof of a regional fault direction.",
  },
  {
    term: "Low magnetic zones",
    explanation:
      "areas with relatively weaker magnetic responses. These may reflect differences in lithology, alteration, or geological contacts, but magnetic intensity alone cannot conclusively identify a rock formation.",
  },
  {
    term: "Intermediate magnetic zones",
    explanation:
      "areas with intermediate magnetic responses that can help distinguish magnetic domains.",
  },
  {
    term: "High magnetic zones",
    explanation:
      "areas with stronger magnetic responses that may be associated with magnetically susceptible rocks, including some basement lithologies. This is not a definitive rock classification.",
  },
];

const CONTEXT_TERM_PATTERNS: Record<string, RegExp> = {
  "Candidate magnetic lineaments": /lineament/i,
  "Circular mean orientation": /circular mean/i,
  "Low magnetic zones": /low magnetic/i,
  "Intermediate magnetic zones": /intermediate magnetic/i,
  "High magnetic zones": /high magnetic/i,
};

export function geologicalContextExplanations(
  lines: string[],
): GeologicalContextExplanation[] {
  const joined = lines.join("\n");
  return GEOLOGICAL_CONTEXT_EXPLANATIONS.filter((entry) =>
    CONTEXT_TERM_PATTERNS[entry.term]?.test(joined),
  );
}

export type OrientationStatistics = {
  datasetName: string;
  /** Circular (doubled-angle) mean of undirected azimuths, degrees 0–180. */
  circularMeanDeg: number | null;
  /** Most frequent 15° rose sector [start, end) in degrees, when reported. */
  dominantRoseBinDeg: [number, number] | null;
  /** Total candidate lineaments in the survey, when reported. */
  totalLineaments: number | null;
};

/**
 * Split the combined orientation theme into its separate statistics.
 * The circular mean (average direction) and the dominant rose bin (most
 * frequent 15° sector) are different measurements and are never merged.
 * No cardinal direction label is asserted here.
 */
export function geologicalOrientationStats(
  conditioning: ConditioningFeatures,
): OrientationStatistics[] {
  const items =
    conditioning?.geological_context ||
    conditioning?.catalogue_overlay?.geological_context ||
    [];
  const stats: OrientationStatistics[] = [];
  for (const item of items) {
    const theme = item.structural_orientation_theme;
    if (!theme) continue;
    const meanMatch = theme.match(/circular mean\s+(\d+(?:\.\d+)?)\s*°/i);
    const binMatch = theme.match(
      /dominant rose bin\s+(\d+(?:\.\d+)?)\s*[–-]\s*(\d+(?:\.\d+)?)\s*°/i,
    );
    const totalMatch = theme.match(/\bn\s*=\s*(\d+)/i);
    if (!meanMatch && !binMatch && !totalMatch) continue;
    stats.push({
      datasetName: item.display_name || item.geo_id || "catalogue dataset",
      circularMeanDeg: meanMatch ? Number(meanMatch[1]) : null,
      dominantRoseBinDeg: binMatch
        ? [Number(binMatch[1]), Number(binMatch[2])]
        : null,
      totalLineaments: totalMatch ? Number(totalMatch[1]) : null,
    });
  }
  return stats;
}
