// Reference (Node) implementation of the CI report analyzer.
// Reads a Playwright JSON report and prints a summary: counts, percentiles,
// slowest tests and slowest files. The Rust tool in ../report-tool produces identical output.
import { readFileSync } from "node:fs";

const path = process.argv[2];
if (!path) {
  console.error("usage: analyze-report.mjs <playwright-report.json>");
  process.exit(2);
}

const report = JSON.parse(readFileSync(path, "utf8"));
const tests = [];

function walk(suite, inheritedFile) {
  const file = suite.file ?? inheritedFile ?? "";
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests ?? []) {
      const duration = (t.results ?? []).reduce((sum, r) => sum + r.duration, 0);
      tests.push({ title: spec.title, file: spec.file ?? file, status: t.status, duration });
    }
  }
  for (const child of suite.suites ?? []) walk(child, file);
}
for (const suite of report.suites ?? []) walk(suite, "");

const byDurationDesc = (a, b) =>
  b.duration - a.duration ||
  (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) ||
  (a.title < b.title ? -1 : a.title > b.title ? 1 : 0);

const sorted = tests.map((t) => t.duration).sort((a, b) => a - b);
const percentile = (p) =>
  sorted.length ? sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] : 0;

const files = new Map();
for (const t of tests) {
  const f = files.get(t.file) ?? { file: t.file, duration_ms: 0, tests: 0 };
  f.duration_ms += t.duration;
  f.tests += 1;
  files.set(t.file, f);
}

const count = (status) => tests.filter((t) => t.status === status).length;
const summary = {
  total: tests.length,
  passed: count("expected"),
  failed: count("unexpected"),
  flaky: count("flaky"),
  skipped: count("skipped"),
  total_duration_ms: sorted.reduce((a, b) => a + b, 0),
  p50_ms: percentile(0.5),
  p95_ms: percentile(0.95),
  max_ms: sorted.length ? sorted[sorted.length - 1] : 0,
  slowest: [...tests]
    .sort(byDurationDesc)
    .slice(0, 10)
    .map((t) => ({ title: t.title, file: t.file, duration_ms: t.duration })),
  slowest_files: [...files.values()]
    .sort(
      (a, b) => b.duration_ms - a.duration_ms || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0),
    )
    .slice(0, 5),
};

console.log(JSON.stringify(summary, null, 2));
