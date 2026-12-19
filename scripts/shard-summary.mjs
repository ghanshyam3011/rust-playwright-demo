// Builds the Markdown comparison for the sharding workflow from the GitHub jobs API response.
//   node scripts/shard-summary.mjs <jobs.json> <unsharded-report.json> <merged-report.json>
// Writes to stdout and, when set, to $GITHUB_STEP_SUMMARY. Exits 1 if the sharded run did not
// execute exactly the same number of tests as the unsharded run.
import { appendFileSync, readFileSync } from "node:fs";

const [jobsFile, unshardedFile, mergedFile] = process.argv.slice(2);
if (!jobsFile || !unshardedFile || !mergedFile) {
  console.error("usage: shard-summary.mjs <jobs.json> <unsharded.json> <merged.json>");
  process.exit(2);
}

const jobs = JSON.parse(readFileSync(jobsFile, "utf8")).jobs;
const secs = (a, b) => (new Date(b) - new Date(a)) / 1000;
const fmt = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${s.toFixed(0)}s`);
const testStep = (job) => {
  const step = job.steps.find((s) => s.name === "Run Playwright tests");
  return step ? secs(step.started_at, step.completed_at) : Number.NaN;
};
const total = (job) => secs(job.started_at, job.completed_at);

const unsharded = jobs.find((j) => j.name === "unsharded");
const shards = jobs.filter((j) => /^shard \d+\/\d+$/.test(j.name));
const merge = jobs.find((j) => j.name === "merge reports");
if (!unsharded || !shards.length || !merge) {
  console.error("expected jobs 'unsharded', 'shard N/M' and 'merge reports'");
  process.exit(1);
}

const count = (file) => {
  const { stats } = JSON.parse(readFileSync(file, "utf8"));
  return {
    ran: stats.expected + stats.unexpected + stats.flaky,
    failed: stats.unexpected,
    flaky: stats.flaky,
  };
};
const a = count(unshardedFile);
const b = count(mergedFile);
const sameCount = a.ran === b.ran;

const slowestTestStep = Math.max(...shards.map(testStep));
const slowestShardJob = Math.max(...shards.map(total));
const firstStart = Math.min(...shards.map((j) => +new Date(j.started_at)));
const mergeStep = merge.steps.find((s) => s.name === "Merge reports");
const shardedWall = secs(firstStart, mergeStep.completed_at);
const unshardedWall = total(unsharded);
const setup = (job) => total(job) - testStep(job);
const n = shards.length;
const shardedBilled = shards.reduce((sum, j) => sum + total(j), 0) + total(merge);

const speed = (x, y) =>
  x >= y ? `${(x / y).toFixed(1)}x faster` : `${(y / x).toFixed(1)}x slower`;

const md = [
  `## Playwright sharding: 1 job vs ${n} shards`,
  "",
  `${a.ran} tests, 4 workers per job, one runner VM per job (step times have 1-second resolution).`,
  "",
  `| | Unsharded (1 job) | Sharded (${n} jobs) | Result |`,
  "|---|---|---|---|",
  `| **Test execution** (\`playwright test\` step) | ${fmt(testStep(unsharded))} | ${fmt(slowestTestStep)} (slowest shard) | ${speed(testStep(unsharded), slowestTestStep)} |`,
  `| Setup per job (checkout, install, browser) | ${fmt(setup(unsharded))} | ${fmt(Math.max(...shards.map(setup)))} per shard | paid ${n}x in parallel |`,
  `| **Wall-clock to finished results** | ${fmt(unshardedWall)} | ${fmt(shardedWall)} (incl. merging reports) | ${speed(unshardedWall, shardedWall)} |`,
  `| Billed runner time (all jobs added up) | ${fmt(total(unsharded))} | ${fmt(shardedBilled)} | ${(shardedBilled / total(unsharded)).toFixed(1)}x the compute |`,
  "",
  `Per shard test time: ${shards.map((j) => `${j.name.replace("shard ", "")} ${fmt(testStep(j))}`).join(", ")}`,
  "",
  `- Same tests executed: **${sameCount ? "yes" : "NO"}** (${a.ran} unsharded, ${b.ran} merged from ${n} shards; failed ${a.failed}/${b.failed}, flaky ${a.flaky}/${b.flaky})`,
  `- Slowest shard job in full: ${fmt(slowestShardJob)}. The merged HTML report is attached to this run as the \`playwright-html-report\` artifact.`,
  "- Sharding shortens the test step, not the setup. It wins only when test time is much larger than per-job setup, and it always costs more total runner minutes.",
  "",
].join("\n");

console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
if (!sameCount) process.exit(1);
