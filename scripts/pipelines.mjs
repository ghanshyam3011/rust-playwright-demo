// Shared pieces for the local benchmark (bench.mjs) and the GitHub Actions job (ci-run.mjs):
// stage definitions for the two pipelines, a timed shell helper and a median helper.
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FILES = "tests playwright.config.ts app/server.mjs scripts";
export const RUST_BIN = "report-tool/target/release/report-tool";
export const SYNTHETIC = "results/synthetic-report.json";

// Bash parameter expansion: use a throw-away npm cache only when NPM_CACHE is set (cold-cache runs).
// biome-ignore lint/suspicious/noTemplateCurlyInString: this is bash syntax, not a JS template
const CACHE_FLAG = '${NPM_CACHE:+--cache "$NPM_CACHE"}';

export function sh(cmd, env = {}) {
  const t0 = performance.now();
  const r = spawnSync("bash", ["-c", cmd], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  const ms = performance.now() - t0;
  if (r.status !== 0) {
    throw new Error(`command failed (${r.status}): ${cmd}\n${r.stdout}\n${r.stderr}`);
  }
  return { ms, stdout: r.stdout };
}

export const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// kind "swap": a different tool does this job.  kind "same": both pipelines use the identical tool.
export const pipelines = {
  baseline: (tag) => [
    {
      id: "install",
      label: "Install lint/format tooling (cold npm cache)",
      kind: "swap",
      before: "rm -rf tools-baseline/node_modules",
      cmd: `npm ci --prefix tools-baseline --no-audit --no-fund ${CACHE_FLAG}`,
    },
    {
      id: "lint",
      label: "Lint + format check",
      kind: "swap",
      cmd: `tools-baseline/node_modules/.bin/eslint -c tools-baseline/eslint.config.mjs ${FILES} && tools-baseline/node_modules/.bin/prettier --config tools-baseline/.prettierrc --check ${FILES}`,
    },
    {
      id: "typecheck",
      label: "Type-check (tsc)",
      kind: "same",
      cmd: "node_modules/.bin/tsc --noEmit",
    },
    {
      id: "playwright",
      label: "Run Playwright suite (32 tests)",
      kind: "same",
      cmd: `node_modules/.bin/playwright test`,
      env: { CI: "1", PW_JSON_REPORT: `results/${tag}-report.json` },
    },
    {
      id: "analyze-real",
      label: "Analyze report: real run (32 tests)",
      kind: "swap",
      cmd: `node scripts/analyze-report.mjs results/${tag}-report.json > results/${tag}-analysis-real.json`,
    },
    {
      id: "analyze-big",
      label: "Analyze report: synthetic 200k tests (88 MB)",
      kind: "swap",
      cmd: `node scripts/analyze-report.mjs ${SYNTHETIC} > results/${tag}-analysis-big.json`,
    },
  ],
  rust: (tag) => [
    {
      id: "install",
      label: "Install lint/format tooling (cold npm cache)",
      kind: "swap",
      before: "rm -rf tools-rust/node_modules",
      cmd: `npm ci --prefix tools-rust --no-audit --no-fund ${CACHE_FLAG}`,
    },
    {
      id: "lint",
      label: "Lint + format check",
      kind: "swap",
      cmd: `tools-rust/node_modules/.bin/biome check --config-path=tools-rust ${FILES}`,
    },
    {
      id: "typecheck",
      label: "Type-check (tsc)",
      kind: "same",
      cmd: "node_modules/.bin/tsc --noEmit",
    },
    {
      id: "playwright",
      label: "Run Playwright suite (32 tests)",
      kind: "same",
      cmd: `node_modules/.bin/playwright test`,
      env: { CI: "1", PW_JSON_REPORT: `results/${tag}-report.json` },
    },
    {
      id: "analyze-real",
      label: "Analyze report: real run (32 tests)",
      kind: "swap",
      cmd: `${RUST_BIN} results/${tag}-report.json > results/${tag}-analysis-real.json`,
    },
    {
      id: "analyze-big",
      label: "Analyze report: synthetic 200k tests (88 MB)",
      kind: "swap",
      cmd: `${RUST_BIN} ${SYNTHETIC} > results/${tag}-analysis-big.json`,
    },
  ],
};

// Stage list for CI: the install stage is measured twice, because on GitHub Actions the npm
// cache is normally warm (restored by actions/setup-node) but a first run is cold.
export function ciStages(tag) {
  return pipelines[tag](tag).flatMap((stage) =>
    stage.id !== "install"
      ? [stage]
      : [
          {
            ...stage,
            id: "install-warm",
            label: "Install lint/format tooling (warm npm cache)",
            cache: "warm",
          },
          {
            ...stage,
            id: "install-cold",
            label: "Install lint/format tooling (cold npm cache)",
            cache: "cold",
          },
        ],
  );
}
