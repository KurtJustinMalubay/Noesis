import assert from "node:assert/strict";
import {
  getMotionDuration,
  getMotionProfile,
} from "../src/utils/motionProfile.ts";

assert.equal(
  getMotionProfile({ deviceMemory: 2, hardwareConcurrency: 8 }),
  "efficient"
);
assert.equal(
  getMotionProfile({ deviceMemory: 8, hardwareConcurrency: 2 }),
  "efficient"
);
assert.equal(
  getMotionProfile({ deviceMemory: 8, hardwareConcurrency: 8 }),
  "standard"
);
assert.equal(
  getMotionProfile({}),
  "standard",
  "devices that do not report capability metrics (e.g. Safari/Firefox) should default to standard motion"
);
assert.equal(
  getMotionProfile({ hardwareConcurrency: 8 }),
  "standard",
  "a missing memory metric (undefined navigator.deviceMemory) should keep capable devices in standard profile"
);
assert.equal(
  getMotionProfile({ deviceMemory: 0, hardwareConcurrency: Number.NaN }),
  "standard"
);
assert.equal(getMotionDuration(200), 200);
assert.equal(getMotionDuration(200, "efficient"), 150);

console.log("Adaptive motion profile checks passed.");
