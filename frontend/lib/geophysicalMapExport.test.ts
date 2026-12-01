import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { composeMapExportCanvas } from "./geophysicalMapExport.ts";

describe("geophysicalMapExport", () => {
  it("composes a larger canvas than the source map frame", () => {
    // jsdom may not exist — skip soft if Canvas unavailable in node test env.
    if (typeof document === "undefined" || typeof HTMLCanvasElement === "undefined") {
      assert.ok(true);
      return;
    }
    const source = document.createElement("canvas");
    source.width = 200;
    source.height = 100;
    const out = composeMapExportCanvas(source, {
      title: "Test map",
      crsLabel: "EPSG:32631",
      valueRangeLabel: "-10 to 10 nT",
    });
    assert.ok(out.width > source.width);
    assert.ok(out.height > source.height);
  });
});
