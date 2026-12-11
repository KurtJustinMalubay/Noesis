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
  "efficient",
  "devices that do not report capability metrics should use conservative motion"
);
assert.equal(
  getMotionProfile({ hardwareConcurrency: 8 }),
  "efficient",
  "a missing memory metric should keep the device in the conservative profile"
);
assert.equal(
  getMotionProfile({ deviceMemory: 0, hardwareConcurrency: Number.NaN }),
  "efficient"
);
assert.equal(getMotionDuration(200), 200);
assert.equal(getMotionDuration(200, "efficient"), 150);

console.log("Adaptive motion profile checks passed.");
