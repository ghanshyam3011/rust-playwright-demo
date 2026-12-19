// Runs the same CI pipeline twice - once with a plain Node toolchain ("baseline"), once with
// Rust-powered tools ("rust") - and writes results/comparison.{json,html}.
//
//   node scripts/bench.mjs            # BENCH_RUNS=3 by default, medians are reported
//   BENCH_RUNS=5 node scripts/bench.mjs
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, RUST_BIN, SYNTHETIC, median, pipelines, sh } from "./pipelines.mjs";

const RUNS = Number(process.env.BENCH_RUNS || 3);

mkdirSync(join(ROOT, "results"), { recursive: true });

// ---- one-time setup ----
console.log("Preparing: synthetic report + Rust build");
try {
  readFileSync(join(ROOT, SYNTHETIC));
} catch {
  sh(`node scripts/gen-synthetic-report.mjs ${SYNTHETIC} 200000`);
}
let rustBuildMs = null;
if (process.env.BENCH_REBUILD !== "0") {
  sh("cd report-tool && cargo clean");
  rustBuildMs = sh("cd report-tool && cargo build --release").ms;
} else {
  sh(`test -x ${RUST_BIN}`);
}

// ---- measured runs (baseline and rust interleaved to spread out machine noise) ----
const samples = { baseline: {}, rust: {} };
for (let run = 1; run <= RUNS; run++) {
  for (const name of ["baseline", "rust"]) {
    for (const stage of pipelines[name](name)) {
      const cache = mkdtempSync(join(tmpdir(), "npm-cache-"));
      if (stage.before) sh(stage.before);
      const { ms } = sh(stage.cmd, { NPM_CACHE: cache, ...stage.env });
      rmSync(cache, { recursive: true, force: true });
      samples[name][stage.id] = [...(samples[name][stage.id] ?? []), ms];
      console.log(
        `run ${run}/${RUNS}  ${name.padEnd(8)} ${stage.id.padEnd(13)} ${ms.toFixed(0)} ms`,
      );
    }
  }
}

// ---- correctness: the Rust analyzer must agree with the Node reference on identical input ----
const agree = (input) => {
  const node = JSON.parse(sh(`node scripts/analyze-report.mjs ${input}`).stdout);
  const rust = JSON.parse(sh(`${RUST_BIN} ${input}`).stdout);
  return JSON.stringify(node) === JSON.stringify(rust);
};
const verification = {
  real: agree("results/baseline-report.json"),
  synthetic: agree(SYNTHETIC),
};
console.log("analyzers agree:", verification);

// ---- footprint ----
const footprint = (dir) => ({
  size_mb: Number(sh(`du -sk ${dir}/node_modules | cut -f1`).stdout) / 1024,
  packages: Number(
    sh(
      `find ${dir}/node_modules -name package.json -not -path "*/node_modules/*/node_modules/*/node_modules/*" | wc -l`,
    ).stdout,
  ),
});
const footprints = { baseline: footprint("tools-baseline"), rust: footprint("tools-rust") };

// ---- results ----
const stages = pipelines.baseline("baseline").map((s) => {
  const b = median(samples.baseline[s.id]);
  const r = median(samples.rust[s.id]);
  return {
    id: s.id,
    label: s.label,
    kind: s.kind,
    baseline_ms: b,
    rust_ms: r,
    speedup: b / r,
    baseline_samples: samples.baseline[s.id],
    rust_samples: samples.rust[s.id],
  };
});
const total = (key, filter = () => true) =>
  stages.filter(filter).reduce((sum, s) => sum + s[key], 0);
const result = {
  generated_at: new Date().toISOString(),
  runs: RUNS,
  machine: {
    cpus: Number(sh("nproc").stdout),
    node: process.version,
    rustc: sh("rustc --version").stdout.trim(),
  },
  rust_build_ms: rustBuildMs,
  verification,
  footprints,
  stages,
  totals: {
    // "pipeline" totals exclude the synthetic 200k-test stress stage
    baseline_ms: total("baseline_ms", (s) => s.id !== "analyze-big"),
    rust_ms: total("rust_ms", (s) => s.id !== "analyze-big"),
    baseline_with_stress_ms: total("baseline_ms"),
    rust_with_stress_ms: total("rust_ms"),
  },
};
writeFileSync(join(ROOT, "results/comparison.json"), JSON.stringify(result, null, 2));
writeFileSync(join(ROOT, "results/comparison.html"), renderHtml(result));
console.log("\nWrote results/comparison.json and results/comparison.html");

// ---------------------------------------------------------------------------------------------
function fmt(ms) {
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(0)} ms`;
}

function renderHtml(d) {
  const maxByStage = (s) => Math.max(s.baseline_ms, s.rust_ms);
  const verdict = (s) => {
    if (s.kind === "same") return `<span class="tag same">same tool</span>`;
    return s.speedup >= 1
      ? `<span class="tag win">${s.speedup.toFixed(1)}x faster</span>`
      : `<span class="tag lose">${(1 / s.speedup).toFixed(1)}x slower</span>`;
  };
  const rows = d.stages
    .map(
      (s) => `
    <section class="stage">
      <div class="stage-head"><h3>${s.label}</h3>${verdict(s)}</div>
      <div class="bar-row"><span class="who">Plain Node</span>
        <div class="track"><div class="bar base" style="width:${((s.baseline_ms / maxByStage(s)) * 100).toFixed(1)}%"></div></div>
        <span class="val">${fmt(s.baseline_ms)}</span></div>
      <div class="bar-row"><span class="who">Rust-powered</span>
        <div class="track"><div class="bar rust" style="width:${((s.rust_ms / maxByStage(s)) * 100).toFixed(1)}%"></div></div>
        <span class="val">${fmt(s.rust_ms)}</span></div>
    </section>`,
    )
    .join("");

  const pw = d.stages.find((s) => s.id === "playwright");
  const big = d.stages.find((s) => s.id === "analyze-big");
  const lint = d.stages.find((s) => s.id === "lint");
  const inst = d.stages.find((s) => s.id === "install");
  const t = d.totals;
  const saved = t.baseline_ms - t.rust_ms;
  const net = saved >= 0 ? `${fmt(saved)} faster per run` : `${fmt(-saved)} slower per run`;
  const installNote =
    inst.speedup >= 1
      ? `Tool install went from ${fmt(inst.baseline_ms)} to ${fmt(inst.rust_ms)}.`
      : `Tool install was actually <em>slower</em> (${fmt(inst.baseline_ms)} vs ${fmt(inst.rust_ms)}): Biome is one ${d.footprints.rust.size_mb.toFixed(0)} MB native binary, bigger than ESLint plus Prettier (${d.footprints.baseline.size_mb.toFixed(0)} MB), and this run used a cold npm cache.`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Playwright CI: plain Node vs Rust-powered tooling</title>
<style>
  :root { --base:#6b7a90; --rust:#d9622b; --ink:#1d2330; --muted:#5c6577; --line:#e3e6ec; --bg:#f7f8fa; }
  * { box-sizing: border-box; }
  body { font: 15px/1.5 system-ui, sans-serif; color: var(--ink); background: var(--bg); margin: 0; padding: 32px 16px; }
  main { max-width: 860px; margin: 0 auto; }
  h1 { font-size: 26px; margin: 0 0 4px; } h2 { font-size: 18px; margin: 32px 0 8px; } h3 { font-size: 15px; margin: 0; }
  .sub { color: var(--muted); margin: 0 0 24px; }
  .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
  .card { background: #fff; border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; }
  .card .n { font-size: 24px; font-weight: 650; } .card .l { color: var(--muted); font-size: 13px; }
  .stage { background: #fff; border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; margin: 10px 0; }
  .stage-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
  .bar-row { display: grid; grid-template-columns: 100px 1fr 80px; align-items: center; gap: 10px; margin: 4px 0; font-size: 13px; }
  .track { background: #eef0f4; border-radius: 4px; height: 14px; } .bar { height: 14px; border-radius: 4px; min-width: 2px; }
  .bar.base { background: var(--base); } .bar.rust { background: var(--rust); } .val { text-align: right; font-variant-numeric: tabular-nums; }
  .tag { font-size: 12px; padding: 2px 8px; border-radius: 99px; font-weight: 600; }
  .tag.win { background: #e2f4e7; color: #17692f; } .tag.same { background: #eceef3; color: var(--muted); } .tag.lose { background: #fbe5e0; color: #9a2a14; }
  .note { background: #fff; border-left: 4px solid var(--rust); padding: 12px 16px; border-radius: 6px; margin: 10px 0; }
  table { border-collapse: collapse; width: 100%; background:#fff; border:1px solid var(--line); border-radius:10px; font-size: 14px; }
  td, th { padding: 8px 12px; border-bottom: 1px solid var(--line); text-align: left; } th { color: var(--muted); font-weight: 600; }
  small, .fine { color: var(--muted); font-size: 12.5px; }
</style></head><body><main>
<h1>Playwright CI: plain Node vs Rust-powered tooling</h1>
<p class="sub">Same app, same 32 Playwright tests, same machine (${d.machine.cpus} CPUs, Node ${d.machine.node}, ${d.machine.rustc}). Median of ${d.runs} interleaved runs. Generated ${d.generated_at}.</p>

<div class="cards">
  <div class="card"><div class="n">${fmt(t.baseline_ms)} → ${fmt(t.rust_ms)}</div><div class="l">whole pipeline (the 88&nbsp;MB stress test is not included in this total)</div></div>
  <div class="card"><div class="n">${big.speedup.toFixed(1)}x</div><div class="l">faster on the 200k-test report (${fmt(big.baseline_ms)} → ${fmt(big.rust_ms)})</div></div>
  <div class="card"><div class="n">${pw.speedup.toFixed(2)}x</div><div class="l">Playwright run itself (${fmt(pw.baseline_ms)} vs ${fmt(pw.rust_ms)}): no real change, as expected</div></div>
</div>

<h2>Stage by stage</h2>${rows}

<h2>What this tells you</h2>
<div class="note"><b>The tests themselves did not get faster.</b> Playwright spends its time in the browser and waiting on the app, and it ran the same way in both pipelines (${fmt(pw.baseline_ms)} vs ${fmt(pw.rust_ms)}; any difference is noise). This is ${((pw.baseline_ms / t.baseline_ms) * 100).toFixed(0)}% of the baseline pipeline.</div>
<div class="note"><b>Rust helps the work around the tests, with one exception.</b> Lint and format went from ${fmt(lint.baseline_ms)} to ${fmt(lint.rust_ms)} (${lint.speedup.toFixed(0)}x). ${installNote} Net effect on the pipeline: ${net}.</div>
<div class="note"><b>Custom Rust matters only at scale.</b> On the tiny real report, startup time dominates and the gap is small. On the synthetic 200k-test report the Rust analyzer is ${big.speedup.toFixed(1)}x faster. Few suites produce reports that large, so measure before writing your own tool.</div>

<h2>Extra facts</h2>
<table>
  <tr><th></th><th>Plain Node</th><th>Rust-powered</th></tr>
  <tr><td>Lint/format tooling on disk</td><td>${d.footprints.baseline.size_mb.toFixed(0)} MB, ${d.footprints.baseline.packages} packages</td><td>${d.footprints.rust.size_mb.toFixed(0)} MB, ${d.footprints.rust.packages} packages</td></tr>
  <tr><td>Analyzer output identical to Node reference?</td><td colspan="2">real report: <b>${d.verification.real ? "yes" : "NO"}</b> &nbsp; synthetic report: <b>${d.verification.synthetic ? "yes" : "NO"}</b></td></tr>
  <tr><td>One-time cost: compile the Rust analyzer</td><td colspan="2">${d.rust_build_ms ? `${fmt(d.rust_build_ms)} (clean release build; cache <code>report-tool/target</code> in CI so you pay it rarely)` : "skipped this run"}</td></tr>
</table>

<h2>How to read this fairly</h2>
<p class="fine">Single machine, small suite, local app with simulated latency, so absolute numbers will differ in your CI. Install runs with a cold npm cache each time, which exaggerates install cost compared with a warm CI cache. The 200k-test report is generated data, not a real run. Type-check and the Playwright run are identical in both pipelines on purpose, to show what Rust does <em>not</em> change.</p>
</main></body></html>`;
}
