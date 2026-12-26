const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function loadGuardian() {
  const values = new Map();
  const window = {
    localStorage: {
      getItem(key) { return values.has(key) ? values.get(key) : null; },
      setItem(key, value) { values.set(key, String(value)); }
    }
  };
  const source = fs.readFileSync("eli-guardian.js", "utf8");
  vm.runInNewContext(source, { window, Date, Math, Object, Array, String, Error });
  return window.ELIGuardian;
}

test("urgent physical danger returns distance and emergency guidance", () => {
  const guardian = loadGuardian();
  const report = guardian.analyze("جان من در خطر است و کسی تهدید به حمله کرده");
  assert.equal(report.severity, "urgent");
  assert.equal(report.verified, false);
  assert.equal(report.source, "user_report");
  assert.ok(report.steps.some(step => step.includes("محل امن")));
  assert.ok(report.steps.some(step => step.includes("خدمات اضطراری")));
});

test("digital threat guidance avoids running suspicious files", () => {
  const guardian = loadGuardian();
  const report = guardian.analyze("یک نرم‌افزار مخرب روی گوشی نصب شده");
  assert.equal(report.category, "possible_digital_security");
  assert.equal(report.verified, false);
  assert.ok(report.steps.some(step => step.includes("اجرا نکن")));
  assert.ok(report.steps.some(step => step.includes("سامانه‌های صنعتی")));
});

test("environmental danger includes safe-distance advice", () => {
  const guardian = loadGuardian();
  const report = guardian.analyze("بوی گاز در ساختمان احساس می‌شود");
  assert.equal(report.category, "possible_environmental");
  assert.ok(report.steps.some(step => step.includes("فاصله بگیر")));
});

test("unknown reports remain explicitly unverified and are summarized locally", () => {
  const guardian = loadGuardian();
  const report = guardian.analyze("چراغ اتاق خاموش است");
  assert.equal(report.severity, "unknown");
  assert.equal(report.verified, false);
  assert.equal(guardian.summary().count, 1);
});

test("empty reports are rejected", () => {
  const guardian = loadGuardian();
  assert.throws(() => guardian.analyze("   "), /خالی/);
});


test("incident reports support an explicit follow-up lifecycle", () => {
  const guardian = loadGuardian();
  const report = guardian.analyze("یک مانع خطرناک در مسیر دیده‌ام");
  assert.equal(report.status, "open");
  const reviewing = guardian.updateStatus(report.id, "in_review");
  assert.equal(reviewing.status, "in_review");
  const resolved = guardian.updateLatestStatus("resolved");
  assert.equal(resolved.status, "resolved");
  assert.equal(guardian.summary().resolved, 1);
  assert.equal(guardian.summary().open, 0);
  assert.throws(() => guardian.updateStatus(report.id, "closed"), /معتبر/);
});
