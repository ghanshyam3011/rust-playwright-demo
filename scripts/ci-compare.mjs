// Aggregates results/ci-*.json from all matrix jobs into a Markdown table (for the GitHub job
// summary) plus results/ab-comparison.json.   node scripts/ci-compare.mjs <dir-with-ci-json-files>
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ciStages } from "./pipelines.mjs";

const dir = process.argv[2] ?? "results";
const runs = readdirSync(dir)
  .filter((f) => /^ci-(baseline|rust)-\d+\.json$/.test(f))
  .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
const by = (p) => runs.filter((r) => r.pipeline === p);
if (!by("baseline").length || !by("rust").length) {
  console.error("need results from both pipelines");
  process.exit(1);
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const fmt = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(0)} ms`);
const stat = (p, id) => {
  const xs = by(p).map((r) => r.stages[id]);
  return { median: median(xs), min: Math.min(...xs), max: Math.max(...xs), n: xs.length };
};

const rustLabels = new Map(ciStages("baseline").map((s) => [s.id, s]));
const rows = [...rustLabels.values()].map((s) => {
  const b = stat("baseline", s.id);
  const r = stat("rust", s.id);
  return {
    id: s.id,
    label: s.label,
    kind: s.kind,
    baseline: b,
    rust: r,
    speedup: b.median / r.median,
  };
});

const verdict = (row) => {
  if (row.kind === "same") return `same tool (${row.speedup.toFixed(2)}x)`;
  // Treat results as a tie unless the two ranges (min..max) do not overlap.
  const overlap = row.baseline.min <= row.rust.max && row.rust.min <= row.baseline.max;
  const text =
    row.speedup >= 1
      ? `${row.speedup.toFixed(1)}x faster`
      : `${(1 / row.speedup).toFixed(1)}x slower`;
  return overlap ? `${text} (ranges overlap, treat as noise)` : text;
};

const pipelineTotal = (side) =>
  rows
    .filter((r) => r.id !== "analyze-big" && r.id !== "install-cold")
    .reduce((s, r) => s + r[side].median, 0);
const rustRuns = by("rust");
const buildMs = median(rustRuns.map((r) => r.rust_build_ms).filter((x) => x != null) || [0]);
const allAgree = rustRuns.every((r) => r.verification?.real && r.verification?.synthetic);
const runner = runs[0].runner;

const md = [
  "## Playwright CI: plain Node vs Rust-powered tooling",
  "",
  `Runner: ${runner.os}, ${runner.cpus} CPUs, Node ${runner.node}. ` +
    `${by("baseline").length} baseline runs and ${rustRuns.length} Rust runs, each on its own runner VM. ` +
    "Values are the median, with min–max in brackets.",
  "",
  "| Stage | Plain Node | Rust-powered | Verdict |",
  "|---|---|---|---|",
  ...rows.map(
    (r) =>
      `| ${r.label} | ${fmt(r.baseline.median)} (${fmt(r.baseline.min)}–${fmt(r.baseline.max)}) | ${fmt(r.rust.median)} (${fmt(r.rust.min)}–${fmt(r.rust.max)}) | ${verdict(r)} |`,
  ),
  "",
  `**Pipeline total** (warm-cache install, without the 200k-test stress stage): ` +
    `${fmt(pipelineTotal("baseline"))} → ${fmt(pipelineTotal("rust"))}`,
  "",
  `- Rust analyzer output identical to the Node reference in every run: **${allAgree ? "yes" : "NO"}**`,
  `- Rust build step (one-time, cached afterwards by rust-cache): ${Number.isFinite(buildMs) && buildMs > 0 ? fmt(buildMs) : "n/a"}`,
  "- The 200k-test report is synthetic data. Jobs run on different shared VMs, so only differences larger than the min–max ranges are meaningful.",
  "",
].join("\n");

console.log(md);
writeFileSync(join(dir, "ab-comparison.md"), md);
writeFileSync(join(dir, "ab-comparison.json"), JSON.stringify({ runner, rows, allAgree }, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
if (!allAgree) process.exit(1);
