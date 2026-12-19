// One CI job = one pipeline run. Times every stage and writes results/ci-<pipeline>-<run>.json.
//   node scripts/ci-run.mjs <baseline|rust> <run-number>
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, RUST_BIN, SYNTHETIC, ciStages, sh } from "./pipelines.mjs";

const [pipeline, run = "1"] = process.argv.slice(2);
if (!["baseline", "rust"].includes(pipeline)) {
  console.error("usage: ci-run.mjs <baseline|rust> <run-number>");
  process.exit(2);
}
mkdirSync(join(ROOT, "results"), { recursive: true });

const toolsDir = pipeline === "baseline" ? "tools-baseline" : "tools-rust";
const stages = {};

for (const stage of ciStages(pipeline)) {
  const env = { ...stage.env };
  let cacheDir;
  if (stage.cache === "warm") {
    // Make sure the default npm cache holds these packages (not part of the measurement).
    sh(`npm ci --prefix ${toolsDir} --no-audit --no-fund`);
  }
  if (stage.cache === "cold") {
    cacheDir = mkdtempSync(join(tmpdir(), "npm-cache-"));
    env.NPM_CACHE = cacheDir;
  }
  if (stage.before) sh(stage.before);
  const { ms } = sh(stage.cmd, env);
  if (cacheDir) rmSync(cacheDir, { recursive: true, force: true });
  stages[stage.id] = ms;
  console.log(`${pipeline} #${run}  ${stage.id.padEnd(13)} ${ms.toFixed(0)} ms`);
}

// The Rust analyzer must agree with the Node reference, otherwise its speed means nothing.
let verification = null;
if (pipeline === "rust") {
  const same = (input) =>
    JSON.stringify(JSON.parse(sh(`node scripts/analyze-report.mjs ${input}`).stdout)) ===
    JSON.stringify(JSON.parse(sh(`${RUST_BIN} ${input}`).stdout));
  verification = { real: same("results/rust-report.json"), synthetic: same(SYNTHETIC) };
  console.log("analyzers agree:", verification);
  if (!verification.real || !verification.synthetic) process.exitCode = 1;
}

writeFileSync(
  join(ROOT, `results/ci-${pipeline}-${run}.json`),
  JSON.stringify(
    {
      pipeline,
      run: Number(run),
      runner: { os: process.platform, cpus: cpus().length, node: process.version },
      rust_build_ms: process.env.RUST_BUILD_MS ? Number(process.env.RUST_BUILD_MS) : null,
      stages,
      verification,
    },
    null,
    2,
  ),
);
