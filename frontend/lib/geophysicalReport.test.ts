import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildGeophysicalResearchReportHtml } from "./geophysicalReport.ts";

describe("geophysicalReport", () => {
  it("builds HTML with NOT_VALIDATED and without inventing peer review", () => {
    const html = buildGeophysicalResearchReportHtml({
      dataset: {
        geo_id: "geo_test",
        display_name: "Abeokuta demo",
        asset_kind: "point_grid_csv",
        original_filename: "sheet.csv",
        uploaded_at: "2026-12-01T00:00:00Z",
        measurement_type: "total_magnetic_intensity",
        crs: "EPSG:32632",
        units: "nT",
        validation_status: "validated",
        activation_status: "reporting_only",
        scientific_validation_status: "NOT_VALIDATED",
      },
      lineamentCount: 72,
    });
    assert.match(html, /NOT_VALIDATED/);
    assert.match(html, /Total Magnetic Intensity/);
    assert.match(html, /not confirmed faults/);
    assert.match(html, /No peer-reviewed citations are fabricated here/);
    assert.doesNotMatch(html, /doi\.org\/10\./i);
  });

  it("includes depth product section without inventing values", () => {
    const html = buildGeophysicalResearchReportHtml({
      dataset: {
        geo_id: "geo_depth",
        display_name: "Basement depth sheet",
        asset_kind: "point_grid_csv",
        original_filename: "depth.csv",
        uploaded_at: "2026-12-01T00:00:00Z",
        measurement_type: "depth_to_bedrock",
        crs: "EPSG:32631",
        units: "m",
        validation_status: "validated",
        activation_status: "reporting_only",
        scientific_validation_status: "NOT_VALIDATED",
      },
    });
    assert.match(html, /Depth to basement/);
    assert.match(html, /not interchangeable/i);
    assert.doesNotMatch(html, /derived from TMI/i);
  });
});
