import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildConditioningGroups,
  conditioningSampleCaption,
  geologicalContextLines,
  geologicalOrientationStats,
} from "./conditioning.ts";

test("buildConditioningGroups always exposes overburden and lineaments", () => {
  const groups = buildConditioningGroups({
    schema_channel_count: 13,
    sample_policy: "query_grid_cell",
    sample_row: 4,
    sample_col: 5,
    layers: {
      overburden_thickness: {
        status: "unavailable",
        value: null,
        unit: "m (thickness; not depth-to-interface)",
        reason: "Channel not present",
      },
      lineament_density: {
        status: "nodata",
        value: null,
        unit: "derived density (training units)",
        reason: "Cell is NoData",
      },
      lineament_distance: {
        status: "available",
        value: 42.5,
        unit: "m (distance to nearest lineament segment)",
        reason: null,
      },
    },
  });

  assert.equal(groups.length, 2);
  assert.equal(groups[0].id, "overburden");
  assert.equal(groups[0].title, "Overburden thickness");
  assert.equal(groups[1].id, "lineaments");
  assert.equal(groups[1].title, "Lineaments");

  const overburden = groups[0].metrics[0];
  assert.equal(overburden.status, "unavailable");
  assert.match(overburden.valueText, /Unavailable/i);
  assert.ok(!overburden.valueText.includes("0"));
  assert.match(overburden.whatThisMeans ?? "", /Overburden is the thickness/i);
  assert.match(
    overburden.whatThisMeans ?? "",
    /No independent overburden-thickness dataset currently covers this location/i,
  );
  assert.match(
    overburden.whatThisMeans ?? "",
    /Magnetic intensity measurements cannot be substituted for overburden thickness/i,
  );
  assert.equal(overburden.supportedInProduct, true);
  assert.equal(overburden.availableAtLocation, false);
  assert.equal(overburden.usedInThisAssessment, false);
  assert.match(overburden.usageNote, /Not available in the feature stack/i);

  const density = groups[1].metrics.find((m) => m.key === "lineament_density");
  assert.ok(density);
  assert.equal(density.status, "nodata");
  assert.match(density.valueText, /NoData/);
  assert.equal(density.usedInThisAssessment, false);
  assert.match(density.usageNote, /NoData/i);

  const distance = groups[1].metrics.find((m) => m.key === "lineament_distance");
  assert.ok(distance);
  assert.equal(distance.status, "available");
  assert.equal(distance.valueText, "42.500");
  assert.match(distance.unit || "", /m/);
  assert.equal(distance.usedInThisAssessment, true);
  assert.match(distance.usageNote, /Included in the feature stack/i);
});

test("missing conditioning_features still yields visible unavailable groups", () => {
  const groups = buildConditioningGroups(null);
  assert.equal(groups.length, 2);
  for (const group of groups) {
    assert.ok(group.metrics.length >= 1);
    for (const metric of group.metrics) {
      assert.equal(metric.status, "unavailable");
      assert.match(metric.reason || "", /did not return conditioning_features/);
    }
  }
});

test("available values never coerce null to zero", () => {
  const groups = buildConditioningGroups({
    layers: {
      overburden_thickness: {
        status: "available",
        value: 12,
        unit: "m (thickness; not depth-to-interface)",
      },
      lineament_density: { status: "unavailable", value: null },
      lineament_distance: { status: "nodata", value: null },
    },
  });
  const thickness = groups[0].metrics[0];
  assert.equal(thickness.valueText, "12");
  assert.ok(!groups.flatMap((g) => g.metrics).some((m) => m.valueText === "0"));
});

test("measured zero density is explained as measured, distinct from NoData", () => {
  const groups = buildConditioningGroups({
    layers: {
      overburden_thickness: { status: "unavailable", value: null },
      lineament_density: {
        status: "available",
        value: 0,
        unit: "m_per_m2",
        neighbourhood_window_m: 500,
      },
      lineament_distance: {
        status: "available",
        value: 240,
        unit: "m",
      },
    },
  });
  const lineaments = groups.find((g) => g.id === "lineaments");
  const density = lineaments?.metrics.find((m) => m.key === "lineament_density");
  assert.equal(density?.status, "available");
  assert.equal(density?.valueText, "0");
  assert.match(density?.whatThisMeans ?? "", /Lineament density describes/i);
  assert.match(
    density?.whatThisMeans ?? "",
    /No candidate lineament length was detected inside the defined local search window/i,
  );
  assert.match(density?.whatThisMeans ?? "", /measured local result/i);
  assert.match(
    density?.whatThisMeans ?? "",
    /does not mean the wider survey contains no geological structures/i,
  );
  // The API-provided window and unit are preserved alongside the explanation.
  assert.equal(density?.neighbourhood, "500 m × 500 m window centred on the AOI");
  assert.equal(density?.unit, "m_per_m2");

  const distance = lineaments?.metrics.find((m) => m.key === "lineament_distance");
  assert.equal(distance?.valueText, "240");
  assert.equal(distance?.unit, "m");
  assert.match(
    distance?.whatThisMeans ?? "",
    /nearest mapped candidate magnetic lineament/i,
  );
  assert.match(
    distance?.whatThisMeans ?? "",
    /Candidate magnetic lineaments are interpretations, not confirmed faults or fractures/i,
  );
});

test("NoData density does not claim a measured zero", () => {
  const groups = buildConditioningGroups({
    layers: {
      overburden_thickness: { status: "unavailable", value: null },
      lineament_density: { status: "nodata", value: null },
      lineament_distance: { status: "nodata", value: null },
    },
  });
  const density = groups
    .find((g) => g.id === "lineaments")
    ?.metrics.find((m) => m.key === "lineament_density");
  assert.equal(density?.status, "nodata");
  assert.match(density?.valueText ?? "", /NoData/);
  assert.doesNotMatch(
    density?.whatThisMeans ?? "",
    /No candidate lineament length was detected/i,
  );
});

test("distance primary value uses kilometres and keeps the exact metres", () => {
  const groups = buildConditioningGroups({
    layers: {
      overburden_thickness: { status: "unavailable", value: null },
      lineament_density: { status: "unavailable", value: null },
      lineament_distance: {
        status: "available",
        value: 6337.176,
        unit: "m",
      },
    },
  });
  const distance = groups
    .find((g) => g.id === "lineaments")
    ?.metrics.find((m) => m.key === "lineament_distance");
  assert.equal(distance?.primaryValueText, "approximately 6.34 km");
  assert.equal(distance?.exactValueText, "6,337.176 m");
  assert.equal(distance?.valueText, "6337.176");
  // Unavailable distance never invents a kilometre value.
  const missing = buildConditioningGroups(null)
    .find((g) => g.id === "lineaments")
    ?.metrics.find((m) => m.key === "lineament_distance");
  assert.equal(missing?.primaryValueText, null);
  assert.equal(missing?.exactValueText, null);
});

test("orientation statistics stay separate and assert no cardinal direction", () => {
  const stats = geologicalOrientationStats({
    geological_context: [
      {
        display_name: "Survey",
        structural_orientation_theme:
          "Candidate magnetic lineaments trend ≈ E–W (circular mean 81°) dominant rose bin 90–105° n=72",
      },
    ],
  });
  assert.equal(stats[0].circularMeanDeg, 81);
  assert.deepEqual(stats[0].dominantRoseBinDeg, [90, 105]);
  assert.equal(stats[0].totalLineaments, 72);
  assert.ok(!("trendLabel" in stats[0]));
});

test("conditioningSampleCaption reports policy and cell", () => {
  const caption = conditioningSampleCaption({
    sample_policy: "tensor_centre",
    sample_row: 1,
    sample_col: 2,
    schema_channel_count: 16,
  });
  assert.ok(caption);
  assert.match(caption!, /tensor_centre/);
  assert.match(caption!, /r1 c2/);
  assert.match(caption!, /16 channels/);
});

test("catalogue overlay values are not marked as inference inputs", () => {
  const groups = buildConditioningGroups({
    layers: {
      overburden_thickness: {
        status: "available",
        value: 18.5,
        used_in_inference: false,
        source: "geological_catalogue",
        reason: "Sampled from catalogue",
      },
      lineament_density: { status: "unavailable", value: null },
      lineament_distance: { status: "unavailable", value: null },
    },
  });
  const thickness = groups[0].metrics[0];
  assert.equal(thickness.availableAtLocation, true);
  assert.equal(thickness.usedInThisAssessment, false);
  assert.match(thickness.usageNote, /geological context only/i);
});

test("catalogue metrics expose provenance and the density neighbourhood window", () => {
  const groups = buildConditioningGroups({
    layers: {
      overburden_thickness: { status: "unavailable", value: null },
      lineament_density: {
        status: "available",
        value: 0,
        unit: "m_per_m2",
        source: "geological_catalogue",
        source_geo_id: "geo_survey1",
        neighbourhood_window_m: 500,
        used_in_inference: false,
      },
      lineament_distance: {
        status: "available",
        value: 240,
        unit: "m",
        source: "geological_catalogue",
        source_geo_id: "geo_survey1",
        used_in_inference: false,
      },
    },
  });
  const lineaments = groups.find((g) => g.id === "lineaments");
  const density = lineaments?.metrics.find((m) => m.key === "lineament_density");
  assert.equal(density?.valueText, "0");
  assert.equal(density?.neighbourhood, "500 m × 500 m window centred on the AOI");
  assert.match(density?.provenance ?? "", /geo_survey1/);
  const distance = lineaments?.metrics.find((m) => m.key === "lineament_distance");
  assert.equal(distance?.valueText, "240");
  assert.match(distance?.provenance ?? "", /Activated geological catalogue/);
});

test("geologicalContextLines surfaces dataset-derived orientation without inventing hazards", () => {
  const lines = geologicalContextLines({
    geological_context: [
      {
        display_name: "Client TMI survey",
        structural_orientation_theme:
          "Candidate magnetic lineaments trend ≈ NW–SE (circular mean 130°) dominant rose bin 120–135° n=18",
        scientific_validation_status: "NOT_VALIDATED",
        published_interpretation_themes: [
          "Low magnetic zones associated with sedimentary formations",
        ],
      },
    ],
  });
  assert.ok(
    lines.some((l) => /NW–SE|NW-SE/i.test(l) && /not confirmed faults/i.test(l)),
  );
  assert.ok(lines.some((l) => /sedimentary/i.test(l)));
  assert.ok(!lines.some((l) => /Predominantly NE-SW structural trends/i.test(l)));
});
