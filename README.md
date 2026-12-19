# Playwright CI: plain Node vs Rust-powered tooling

A small, real Playwright (TypeScript) framework plus a benchmark that runs the **same CI pipeline twice**:

| Stage | Plain Node pipeline | Rust-powered pipeline |
|---|---|---|
| Install lint/format tools | ESLint + typescript-eslint + Prettier | Biome (one Rust binary) |
| Lint + format check | `eslint` + `prettier --check` | `biome check` |
| Type-check | `tsc` | `tsc` (unchanged on purpose) |
| Playwright tests | `playwright test` | `playwright test` (unchanged on purpose) |
| Analyze JSON report | `scripts/analyze-report.mjs` | `report-tool/` (custom Rust CLI) |

## Layout
- `app/` - zero-dependency demo shop (login, products, cart) that the tests run against
- `tests/` - Playwright suite: page objects (`pages/`), fixtures with per-test API login, UI + API specs
- `tools-baseline/`, `tools-rust/` - the two lint/format toolchains (separate `package.json` so installs are timed separately)
- `report-tool/` - Rust CLI that summarises a Playwright JSON report (counts, p50/p95, slowest tests/files)
- `scripts/` - Node reference analyzer, synthetic report generator, `bench.mjs` orchestrator
- `results/` - generated: reports and `comparison.html`

## Run it
```bash
npm install
npx playwright install chromium
(cd tools-baseline && npm install) && (cd tools-rust && npm install)
npm test                      # just the Playwright suite
node scripts/bench.mjs        # full comparison, writes results/comparison.html
BENCH_RUNS=5 node scripts/bench.mjs
```
Needs Rust (`cargo`) for `report-tool`.

## GitHub Actions A/B comparison
`.github/workflows/ab-comparison.yml` runs the two pipelines as a matrix: 2 pipelines x 5 repeats = 10 jobs,
each on its own runner VM. A final `compare` job downloads every result and writes a table (median and
min-max per stage) to the run's **Summary** page, flagging differences whose ranges overlap as noise.

- Trigger it from the **Actions** tab (`workflow_dispatch`), or it runs on pushes to `main` and on PRs touching the tooling.
- `scripts/ci-run.mjs` = one job's measured run, `scripts/ci-compare.mjs` = aggregation.
- Install is measured with both a warm npm cache (what CI normally has) and a cold one.
- Locally: `node scripts/ci-run.mjs baseline 1`, `node scripts/ci-run.mjs rust 1`, then `node scripts/ci-compare.mjs results`.

## Playwright sharding workflow
`.github/workflows/sharding.yml` runs the same tests as **one job** and as **four `--shard` jobs**, merges the
blob reports into one HTML report, checks that both ways ran the same number of tests, and writes a comparison
(test time, setup time, wall-clock, billed runner time) to the run summary.

- Run it from **Actions -> Playwright sharding -> Run workflow**. The `scale` input adds generated tests
  (`SCALE_TESTS`, default 600) so there is enough test time for sharding to matter. The 32 real tests alone
  take about 6 s, less than a single job's setup.
- Locally: `SCALE_TESTS=600 npx playwright test --shard=1/4`
