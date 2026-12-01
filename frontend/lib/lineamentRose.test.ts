import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildRosePetals,
  describeOrientationFromAzimuths,
  orientationSectorLabel,
  roseBinsFromAzimuths,
} from "./lineamentRose.ts";

describe("lineamentRose", () => {
  it("bins undirected azimuths into 15° sectors", () => {
    const bins = roseBinsFromAzimuths([10, 20, 45, 45, 170], 15);
    assert.equal(bins.length, 12);
    assert.equal(bins[0].count, 1); // 10°
    assert.equal(bins[1].count, 1); // 20°
    assert.equal(bins[3].count, 2); // 45°
    assert.equal(bins[11].count, 1); // 170°
  });

  it("builds mirrored SVG petals", () => {
    const { petals, maxCount } = buildRosePetals(
      [
        { binStartDeg: 0, binEndDeg: 15, count: 2 },
        { binStartDeg: 15, binEndDeg: 30, count: 0 },
      ],
      { radius: 50, cx: 100, cy: 100 },
    );
    assert.equal(maxCount, 2);
    assert.equal(petals.length, 2); // mirrored pair
    assert.match(petals[0].path, /^M /);
  });

  it("describes orientation from azimuths without hardcoding Abeokuta NE-SW", () => {
    assert.equal(orientationSectorLabel(130), "NW–SE");
    const theme = describeOrientationFromAzimuths([120, 125, 130, 135, 140]);
    assert.ok(theme);
    assert.match(theme!, /NW–SE/);
    assert.match(theme!, /circular mean/);
    assert.doesNotMatch(theme!, /Predominantly NE-SW structural trends/);
  });
});
