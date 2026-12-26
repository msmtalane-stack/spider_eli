const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function loadSpatial() {
  const window = {};
  vm.runInNewContext(fs.readFileSync("eli-echo-spatial.js", "utf8"), { window, Number, Array, Object, Set, String });
  return window.ELIEEchoSpatial;
}

function scan(calibrationId, x = 0.2) {
  return {
    directionAccepted: true,
    pulseQuality: { usable: true, acceptedCount: 4 },
    spatialEvidence: {
      method: "multi-sensor-tdoa",
      coordinateFrame: "rock-local-calibrated-v1",
      calibrationId,
      localPosition: { x, y: -0.1, z: 0.4 },
      uncertaintyMeters: 0.02
    }
  };
}

test("ECHO spatial collector combines points only when calibration IDs match", () => {
  const result = loadSpatial().collect([scan("cal-a"), scan("cal-a", 0.3)]);
  assert.equal(result.available, true);
  assert.equal(result.points.length, 2);
  assert.equal(result.calibrationId, "cal-a");
  assert.equal(result.rejectedCount, 0);
});

test("ECHO spatial collector rejects a mixed-calibration reconstruction", () => {
  const result = loadSpatial().collect([scan("cal-a"), scan("cal-b", 0.3)]);
  assert.equal(result.available, false);
  assert.equal(result.points.length, 0);
  assert.equal(result.rejectedCount, 2);
  assert.equal(result.calibrationId, null);
  assert.match(result.status, /کالیبراسیون‌های متفاوت/);
  assert.ok(result.rejected.every(item => /شناسه‌های کالیبراسیون متفاوت/.test(item.reason)));
});

test("ECHO spatial collector continues to reject phone-only echo measurements", () => {
  const result = loadSpatial().collect([{
    directionAccepted: true,
    pulseQuality: { usable: true, acceptedCount: 5 },
    echoMetrics: [{ resolved: true, delayMs: 8 }]
  }]);
  assert.equal(result.available, false);
  assert.equal(result.points.length, 0);
});


test("ECHO spatial points are never promoted to detected rock layers", () => {
  const result = loadSpatial().collect([scan("cal-a"), scan("cal-a", 0.3), scan("cal-a", 0.6)]);
  assert.equal(result.available, true);
  assert.equal(result.layerDetectionAvailable, false);
  assert.deepEqual(Array.from(result.layerFindings), []);
  assert.match(result.layerStatus, /لایه‌بندی واقعی/);
});
